'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// MessagePort nối THẲNG tới tiến trình bơm riêng (do main bắc cầu). Có nó thì
// sự kiện điều khiển đi thẳng, không qua main -> main đóng băng (modal loop khi
// minimize/maximize/kéo tiêu đề) cũng không làm kẹt bơm.
let injectPort = null;
let lockFrameCb = null;   // host renderer đăng ký để nhận khung JPEG màn khoá
let lockStatusCb = null;  // ... và trạng thái khoá/mở
ipcRenderer.on('inject-port', (e) => {
  injectPort = (e.ports && e.ports[0]) || null;
  if (injectPort) {
    injectPort.onmessage = (ev) => {
      const d = ev.data;
      if (!d) return;
      if (d.type === 'lock-frame' && lockFrameCb) lockFrameCb(d.data);
      else if (d.type === 'lock-status' && lockStatusCb) lockStatusCb(!!d.locked);
    };
    injectPort.start();
  }
});

contextBridge.exposeInMainWorld('api', {
  getTailscaleIp: () => ipcRenderer.invoke('get-tailscale-ip'),
  getConnectableIps: () => ipcRenderer.invoke('get-connectable-ips'),
  getSignalingPort: () => ipcRenderer.invoke('get-signaling-port'),

  // Sổ địa chỉ host (lịch sử) — trả về danh sách đã sắp theo lần dùng gần nhất
  addressBook: {
    get: () => ipcRenderer.invoke('address-book-get'),
    add: (address, name) => ipcRenderer.invoke('address-book-add', address, name),
    remove: (address) => ipcRenderer.invoke('address-book-remove', address),
    rename: (address, name) => ipcRenderer.invoke('address-book-rename', address, name),
  },
  // Tự cập nhật
  appVersion: () => ipcRenderer.invoke('app-version'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateApply: (summary) => ipcRenderer.invoke('update-apply', summary),
  updateFinish: () => ipcRenderer.invoke('update-finish'),
  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', (_e, r) => cb(r)),
  onUpdatePending: (cb) => ipcRenderer.on('update-pending', () => cb()),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, p) => cb(p)),

  // Khung màn khoá (host): agent SYSTEM chụp -> inject-process -> đây.
  onLockFrame: (cb) => { lockFrameCb = cb; },
  onLockStatus: (cb) => { lockStatusCb = cb; },

  captureScreenSource: () => ipcRenderer.invoke('capture-screen-source'),
  listScreens: () => ipcRenderer.invoke('list-screens'),
  setCaptureSource: (id) => ipcRenderer.invoke('set-capture-source', id),

  // Quyền Admin (UIPI) — host cần Admin để điều khiển app quyền cao (VMware…)
  isElevated: () => ipcRenderer.invoke('is-elevated'),
  relaunchAsAdmin: () => ipcRenderer.send('relaunch-as-admin'),

  // Host signaling bridge
  hostStartSignaling: (ip) => ipcRenderer.invoke('host-start-signaling', ip),
  setWindowLock: (locked) => ipcRenderer.invoke('set-window-lock', locked),
  hostSignalingOut: (msg) => ipcRenderer.send('host-signaling-out', msg),
  onSignalingIn: (cb) => ipcRenderer.on('signaling-in', (_e, msg) => cb(msg)),
  onSignalingError: (cb) => ipcRenderer.on('signaling-error', (_e, m) => cb(m)),

  // Host input injection. sentAt: mốc renderer gửi, để đo độ trễ (cùng máy -> cùng
  // đồng hồ). Ưu tiên MessagePort (thẳng tới tiến trình bơm, không qua main);
  // chưa có port thì rơi về IPC đường main cũ.
  injectControl: (evt, hostW, hostH, bounds) => {
    const payload = { evt, hostW, hostH, bounds, sentAt: Date.now() };
    if (injectPort) {
      try { injectPort.postMessage(payload); return; } catch (_) { /* rơi về IPC */ }
    }
    ipcRenderer.send('inject-control', payload);
  },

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
