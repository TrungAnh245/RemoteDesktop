'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getTailscaleIp: () => ipcRenderer.invoke('get-tailscale-ip'),
  getSignalingPort: () => ipcRenderer.invoke('get-signaling-port'),
  captureScreenSource: () => ipcRenderer.invoke('capture-screen-source'),

  // Host signaling bridge
  hostStartSignaling: (ip) => ipcRenderer.invoke('host-start-signaling', ip),
  hostSignalingOut: (msg) => ipcRenderer.send('host-signaling-out', msg),
  onSignalingIn: (cb) => ipcRenderer.on('signaling-in', (_e, msg) => cb(msg)),
  onSignalingError: (cb) => ipcRenderer.on('signaling-error', (_e, m) => cb(m)),

  // Host input injection
  injectControl: (evt, hostW, hostH) =>
    ipcRenderer.send('inject-control', { evt, hostW, hostH }),

  // Viewer: chặn + nhận tổ hợp phím OS-giành
  enableKeyCapture: (list) => ipcRenderer.send('enable-key-capture', list),
  disableKeyCapture: () => ipcRenderer.send('disable-key-capture'),
  onGlobalShortcut: (cb) => ipcRenderer.on('global-shortcut', (_e, combo) => cb(combo)),
});
