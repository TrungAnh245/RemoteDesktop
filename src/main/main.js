'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer, globalShortcut } = require('electron');
const path = require('path');

const { findTailscaleIp } = require('./tailscale');
const { startSignalingServer } = require('./signaling-server');
const { createInjector } = require('./input-injector');
const { loadHook } = require('./native-hook');

const SIGNALING_PORT = 47800;

let mainWindow = null;
let hostServer = null;
let injector = null;
const nativeHook = loadHook();
if (!nativeHook.available) {
  console.warn('[native-hook] không nạp được addon — chế độ suy biến (phím best-effort, tắt khoá host).');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    title: 'Remote Desktop',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

// ---- IPC: host role ----

// Renderer (host) asks for the Tailscale IP to show/bind.
ipcMain.handle('get-tailscale-ip', () => findTailscaleIp());

ipcMain.handle('get-signaling-port', () => SIGNALING_PORT);

// Host renderer owns the WebRTC peer; main owns the socket server and input
// injection. Renderer calls these to run signaling and to inject control.
ipcMain.handle('host-start-signaling', async (_evt, ip) => {
  if (hostServer) hostServer.close();
  injector = injector || createInjector();
  hostServer = startSignalingServer(ip, SIGNALING_PORT, {
    onMessage: (msg) => mainWindow.webContents.send('signaling-in', msg),
    onError: (err) => mainWindow.webContents.send('signaling-error', String(err && err.message || err)),
  });
  try {
    await hostServer.ready; // chờ bind thật sự; ném nếu lỗi (vd cổng bận)
    return { ok: true };
  } catch (err) {
    hostServer = null;
    return { ok: false, error: `Không mở được cổng ${SIGNALING_PORT}: ${err && err.message || err}` };
  }
});

ipcMain.on('host-signaling-out', (_evt, msg) => {
  if (hostServer) hostServer.send(msg);
});

// Host renderer forwards decoded control events here to inject on this machine.
ipcMain.on('inject-control', (_evt, { evt, hostW, hostH }) => {
  if (injector) injector.injectControl(evt, hostW, hostH);
});

ipcMain.handle('capture-screen-source', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen'] });
  return sources.length ? sources[0].id : null;
});

// ---- Viewer: chặn + chuyển tiếp tổ hợp phím OS-giành qua globalShortcut ----
ipcMain.on('enable-key-capture', (_evt, list) => {
  globalShortcut.unregisterAll();
  for (const combo of list) {
    try {
      globalShortcut.register(combo, () => {
        if (mainWindow) mainWindow.webContents.send('global-shortcut', combo);
      });
    } catch {
      // Một số tổ hợp bị Windows giữ cứng — bỏ qua, ghi nhận hạn chế ở README.
    }
  }
});

ipcMain.on('disable-key-capture', () => {
  globalShortcut.unregisterAll();
});

app.whenReady().then(createWindow);

app.on('will-quit', () => { globalShortcut.unregisterAll(); try { nativeHook.stop(); } catch {} });

app.on('window-all-closed', () => {
  if (hostServer) hostServer.close();
  if (process.platform !== 'darwin') app.quit();
});
