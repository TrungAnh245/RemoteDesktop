'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getTailscaleIp: () => ipcRenderer.invoke('get-tailscale-ip'),
  getSignalingPort: () => ipcRenderer.invoke('get-signaling-port'),
  captureScreenSource: () => ipcRenderer.invoke('capture-screen-source'),
  listScreens: () => ipcRenderer.invoke('list-screens'),
  setCaptureSource: (id) => ipcRenderer.invoke('set-capture-source', id),

  // Host signaling bridge
  hostStartSignaling: (ip) => ipcRenderer.invoke('host-start-signaling', ip),
  hostSignalingOut: (msg) => ipcRenderer.send('host-signaling-out', msg),
  onSignalingIn: (cb) => ipcRenderer.on('signaling-in', (_e, msg) => cb(msg)),
  onSignalingError: (cb) => ipcRenderer.on('signaling-error', (_e, m) => cb(m)),

  // Host input injection
  injectControl: (evt, hostW, hostH, bounds) =>
    // sentAt: mốc thời gian renderer gửi, để main đo gap IPC (cùng máy -> cùng
    // đồng hồ -> đo chính xác độ trễ do throttle/nghẽn tiến trình).
    ipcRenderer.send('inject-control', { evt, hostW, hostH, bounds, sentAt: Date.now() }),

  // Native low-level hook (viewer: phím đặc biệt; host: khoá input)
  nativeHookAvailable: () => ipcRenderer.invoke('native-hook-available'),
  nativeHookStart: () => ipcRenderer.send('native-hook-start'),
  nativeHookStop: () => ipcRenderer.send('native-hook-stop'),
  setSuppressKeys: (on) => ipcRenderer.send('native-hook-suppress', on),
  setLockInput: (on) => ipcRenderer.send('native-hook-lock', on),
  onNativeKey: (cb) => ipcRenderer.on('native-key', (_e, evt) => cb(evt)),

  // Nhận file
  fileBegin: (info) => ipcRenderer.send('file-begin', info),
  fileChunk: (info) => ipcRenderer.send('file-chunk', info),
  fileEnd: (info) => ipcRenderer.send('file-end', info),
  onFileProgress: (cb) => ipcRenderer.on('file-progress', (_e, p) => cb(p)),
  onFileDone: (cb) => ipcRenderer.on('file-done', (_e, p) => cb(p)),
  openReceivedFolder: () => ipcRenderer.invoke('open-received-folder'),
  readFileForSend: (p) => ipcRenderer.invoke('read-file-for-send', p),

  // Clipboard sync
  clipWatchStart: () => ipcRenderer.send('clip-watch-start'),
  clipWatchStop: () => ipcRenderer.send('clip-watch-stop'),
  clipApply: (info) => ipcRenderer.send('clip-apply', info),
  onClipLocal: (cb) => ipcRenderer.on('clip-local', (_e, c) => cb(c)),

  // Ghi màn hình
  saveRecording: (bytes) => ipcRenderer.invoke('save-recording', bytes),

  // Log tiến trình chính -> tab Logs
  onLog: (cb) => ipcRenderer.on('app-log', (_e, d) => cb(d)),
});
