'use strict';
// Throwaway spike (Task 0). Dò khả năng codec video của Chromium trong Electron.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

// Một số môi trường cần tắt sandbox/gpu để chạy ẩn ổn định.
app.commandLine.appendSwitch('ignore-gpu-blocklist');

let win;
app.whenReady().then(() => {
  win = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  win.loadFile(path.join(__dirname, 'probe.html'));
});

ipcMain.on('spike-done', () => { app.quit(); });
// An toàn: tự thoát sau 30s dù có kẹt.
setTimeout(() => app.quit(), 30000);
app.on('window-all-closed', () => app.quit());
