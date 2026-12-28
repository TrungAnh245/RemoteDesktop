'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer } = require('electron');
const path = require('path');

const { findTailscaleIp } = require('./tailscale');
const { startSignalingServer } = require('./signaling-server');
const { createInjector } = require('./input-injector');

const SIGNALING_PORT = 47800;

let mainWindow = null;
let hostServer = null;
let injector = null;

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
ipcMain.handle('host-start-signaling', (_evt, ip) => {
  if (hostServer) hostServer.close();
  injector = injector || createInjector();
  hostServer = startSignalingServer(ip, SIGNALING_PORT, {
    // Forward signaling messages up to the host renderer.
    onMessage: (msg) => mainWindow.webContents.send('signaling-in', msg),
  });
  return true;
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

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (hostServer) hostServer.close();
  if (process.platform !== 'darwin') app.quit();
});
