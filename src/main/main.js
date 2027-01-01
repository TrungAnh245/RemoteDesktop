'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer, shell, screen, dialog, utilityProcess, MessageChannelMain, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const { buildTrayIconBGRA } = require('./tray-icon');
const { TASK_NAME: ADMIN_TASK, buildRegisterScript, buildUnregisterScript } = require('./autostart-admin');

const { findTailscaleIp, listConnectableIps } = require('./tailscale');
const { startSignalingServer } = require('./signaling-server');
const { createInjector } = require('./input-injector');
const { loadHook } = require('./native-hook');
const fileReceiver = require('./file-receiver');
const clipboardWatch = require('./clipboard-watch');
const AddressBook = require('../shared/address-book');
const updater = require('./updater');
const fs = require('fs');

const SIGNALING_PORT = 47800;

// Chromium mặc định giấu IP cục bộ sau tên mDNS ".local" trong ICE candidate.
// Hai máy khác nhau không phân giải ".local" của nhau qua Tailscale => ICE không ghép
// được cặp => media không chảy dù signaling đã thông. Tắt đi để phát IP thật (100.x).
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

let mainWindow = null;
let hostServer = null;
let injector = null;      // fallback: bơm trên main (chỉ dùng nếu tiến trình bơm riêng hỏng)
let injectChild = null;   // tiến trình bơm riêng (đường chính)

function uiLog(tag, msg, level) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app-log', { tag, msg: String(msg), level: level || 'info' });
    }
  } catch (_) { /* ignore */ }
}
const nativeHook = loadHook();
if (!nativeHook.available) {
  console.warn('[native-hook] không nạp được addon — chế độ suy biến (phím best-effort, tắt khoá host).');
}

// Cờ dòng lệnh: --hidden (khởi động ẩn xuống khay, dùng khi auto-start cùng
// Windows), --relaunched-admin (bản elevated, bỏ qua single-instance lock vì bản
// cũ đang tự thoát).
const START_HIDDEN = process.argv.includes('--hidden');
let isQuitting = false; // chỉ thoát hẳn khi qua menu khay "Thoát"
let tray = null;
let closeToTrayNoticed = false;

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function autoStartEnabled() {
  try { return !!app.getLoginItemSettings().openAtLogin; } catch (_) { return false; }
}
function setAutoStart(on) {
  // Ghi registry Run key của user; mở ẩn xuống khay khi boot.
  try { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); } catch (_) {}
}

// Auto-start quyền Admin qua Task Scheduler. Query không cần elevation; tạo/gỡ cần.
function adminAutoStartEnabled() {
  try {
    require('child_process').execFileSync('schtasks', ['/Query', '/TN', ADMIN_TASK],
      { stdio: 'ignore', windowsHide: true });
    return true;
  } catch (_) { return false; }
}
// Chạy một script PowerShell Ở MỨC ADMIN (UAC): mã hoá base64 (UTF-16LE) để tránh
// mọi rắc rối trích dẫn, Start-Process -Verb RunAs -Wait để chờ xong.
function runElevatedPowershell(script, done) {
  try {
    const b64 = Buffer.from(script, 'utf16le').toString('base64');
    const outer = `Start-Process powershell -WindowStyle Hidden -Verb RunAs -Wait -ArgumentList '-NoProfile','-EncodedCommand','${b64}'`;
    require('child_process').execFile('powershell.exe',
      ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', outer],
      { windowsHide: true }, (err) => { if (done) done(err); });
  } catch (e) { if (done) done(e); }
}
function setAdminAutoStart(on) {
  const script = on ? buildRegisterScript(process.execPath) : buildUnregisterScript();
  runElevatedPowershell(script, () => {
    // Bật admin-autostart thì tắt Run key thường (tránh chạy 2 bản). Không cần UAC.
    if (on) { try { setAutoStart(false); } catch (_) {} }
    refreshTrayMenu();
  });
  // UAC chạy nền; cập nhật lại menu sau một nhịp phòng khi -Wait trả chậm.
  setTimeout(refreshTrayMenu, 2500);
}

function refreshTrayMenu() {
  try { if (tray) tray.setContextMenu(buildTrayMenu()); } catch (_) {}
}

function buildTrayMenu() {
  const adminOn = adminAutoStartEnabled();
  return Menu.buildFromTemplate([
    { label: 'Mở cửa sổ Remote Desktop', click: () => showMainWindow() },
    { type: 'separator' },
    {
      label: 'Khởi động cùng Windows',
      type: 'checkbox',
      checked: autoStartEnabled() && !adminOn,
      click: (item) => {
        if (item.checked) {
          // Bật bản thường: nếu đang có bản Admin thì gỡ (tránh chạy 2 bản) — UAC.
          if (adminOn) setAdminAutoStart(false);
          setAutoStart(true);
        } else {
          setAutoStart(false);
        }
        refreshTrayMenu();
      },
    },
    {
      label: 'Khởi động cùng Windows (quyền Admin)',
      type: 'checkbox',
      checked: adminOn,
      click: (item) => { setAdminAutoStart(item.checked); }, // UAC một lần
    },
    { type: 'separator' },
    { label: 'Thoát hẳn', click: () => { isQuitting = true; app.quit(); } },
  ]);
}

function createTray() {
  if (tray) return;
  try {
    const size = 32;
    const img = nativeImage.createFromBitmap(buildTrayIconBGRA(size), { width: size, height: size });
    tray = new Tray(img);
    tray.setToolTip('Remote Desktop — đang chạy nền');
    tray.setContextMenu(buildTrayMenu());
    tray.on('double-click', () => showMainWindow());
  } catch (e) {
    uiLog('win', `không tạo được tray: ${e && e.message}`, 'err');
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    title: 'Remote Desktop',
    show: !START_HIDDEN, // auto-start ẩn: chỉ hiện khi user mở từ khay
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Khi host chia sẻ chính màn hình của nó, viewer có thể bấm minimize
      // cửa sổ này. Mặc định Chromium "throttle" renderer khi cửa sổ bị
      // minimize/che khuất -> IPC chuyển click xuống main bị dồn, xả trễ
      // hàng chục giây (control "đơ"). Tắt throttle để renderer luôn chạy
      // full tốc độ, click luôn tới host ngay cả khi cửa sổ đã minimize.
      backgroundThrottling: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Belt-and-suspenders: một số build Electron tôn trọng gọi runtime này hơn.
  try { mainWindow.webContents.setBackgroundThrottling(false); } catch (_) {}

  // Log vòng đời cửa sổ host: để đối chiếu khi control nghẽn (vd viewer bấm
  // minimize cửa sổ Remote Desktop trên host) — mốc minimize/restore/blur sẽ
  // xuất hiện ngay cạnh các dòng 'IPC trễ' nếu đó là nguyên nhân.
  ['minimize', 'restore', 'show', 'hide', 'focus', 'blur', 'maximize', 'unmaximize'].forEach((ev) => {
    try { mainWindow.on(ev, () => uiLog('win', `cửa sổ host: ${ev}`)); } catch (_) {}
  });

  // Nhấn X không thoát: chỉ ẩn xuống khay để vẫn chạy nền (host vẫn chia sẻ,
  // viewer kết nối lại được). Thoát hẳn qua menu khay "Thoát".
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
      if (!closeToTrayNoticed) {
        closeToTrayNoticed = true;
        try { if (tray) tray.displayBalloon && tray.displayBalloon({ title: 'Remote Desktop', content: 'Vẫn chạy nền ở khay. Nhấp icon để mở lại.' }); } catch (_) {}
      }
    }
  });

  // Dựng tiến trình bơm riêng + nối MessagePort tới renderer ngay khi renderer sẵn
  // sàng (preload đã đăng ký nhận 'inject-port'). Chỉ dựng một lần.
  mainWindow.webContents.on('did-finish-load', setupInjectProcess);

  // Hiện version lên tiêu đề cửa sổ (luôn thấy). Đặt sau load để không bị
  // <title> của trang ghi đè.
  mainWindow.webContents.on('did-finish-load', () => {
    try { mainWindow.setTitle(`Remote Desktop v${app.getVersion()}`); } catch (_) {}
  });

  // Tự kiểm tra bản mới lúc mở app (không chặn UI). Kết quả đẩy xuống renderer
  // để hiện banner "Có bản mới". Lỗi mạng thì im lặng.
  mainWindow.webContents.on('did-finish-load', () => {
    // Bản tải dở từ lần trước (tráo chưa xong) -> mời hoàn tất.
    try {
      if (updater.hasPendingUpdate() && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-pending');
      }
    } catch (_) {}
    updater.checkForUpdate()
      .then((r) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-available', r); })
      .catch(() => {});
  });

  // getDisplayMedia (chụp không-cursor) cần handler cấp nguồn; không hiện picker.
  // Thêm vào đây không ảnh hưởng getUserMedia legacy đang dùng cho capture thường.
  try {
    mainWindow.webContents.session.setDisplayMediaRequestHandler((request, callback) => {
      desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
        const src = sources.find((s) => s.id === pendingCaptureSourceId) || sources[0];
        callback(src ? { video: src } : null);
      }).catch(() => callback(null));
    }, { useSystemPicker: false });
  } catch (e) { uiLog('cursor', `setDisplayMediaRequestHandler lỗi: ${e && e.message}`, 'err'); }
}

// ---- IPC: host role ----

// Renderer (host) asks for the Tailscale IP to show/bind.
ipcMain.handle('get-tailscale-ip', () => findTailscaleIp());

// Mọi địa chỉ IPv4 kết nối được (host bind trên mọi interface) — Tailscale trước.
ipcMain.handle('get-connectable-ips', () => listConnectableIps());

// ---- Sổ địa chỉ host (lịch sử) — lưu JSON ở userData, logic ở shared/address-book ----
function abFile() { return path.join(app.getPath('userData'), 'address-book.json'); }
function abLoad() {
  try {
    const raw = fs.readFileSync(abFile(), 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data.entries) ? data.entries : [];
  } catch (_) { return []; } // thiếu file / JSON hỏng -> coi như rỗng
}
function abSave(entries) {
  try { fs.writeFileSync(abFile(), JSON.stringify({ entries }, null, 2), 'utf8'); } catch (_) {}
  return AddressBook.sortByRecent(entries);
}
ipcMain.handle('address-book-get', () => AddressBook.sortByRecent(abLoad()));
ipcMain.handle('address-book-add', (_e, address, name) => abSave(AddressBook.addEntry(abLoad(), address, name)));
ipcMain.handle('address-book-remove', (_e, address) => abSave(AddressBook.removeEntry(abLoad(), address)));
ipcMain.handle('address-book-rename', (_e, address, name) => abSave(AddressBook.renameEntry(abLoad(), address, name)));

// ---- Tự cập nhật (GitHub Releases) ----
ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('update-check', async () => {
  try { return await updater.checkForUpdate(); }
  catch (e) { return { available: false, error: String(e && e.message || e) }; }
});
ipcMain.handle('update-apply', async (_e, summary) => {
  try {
    await updater.applyUpdate(summary, (got, total) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-progress', { got, total });
      }
    });
    uiLog('update', 'Đã tải xong bản mới, đang thoát để tráo file rồi tự mở lại…');
    isQuitting = true;
    setTimeout(() => app.exit(0), 600); // thoát hẳn (không về khay) để giải phóng app.asar
    return { ok: true };
  } catch (e) {
    uiLog('update', `Cập nhật lỗi: ${e && e.message}`, 'err');
    return { ok: false, error: String(e && e.message || e) };
  }
});

// Hoàn tất bản đã tải dở (nút dự phòng khi lần tráo trước không xong).
ipcMain.handle('update-finish', async () => {
  try {
    updater.finishPendingUpdate();
    uiLog('update', 'Hoàn tất cập nhật: thoát để tráo file rồi tự mở lại…');
    isQuitting = true;
    setTimeout(() => app.exit(0), 600);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});

ipcMain.handle('get-signaling-port', () => SIGNALING_PORT);

// Khoá/mở di chuyển+đổi cỡ cửa sổ. Renderer gọi true khi có viewer vào điều khiển
// (tránh modal-loop đóng băng main khi viewer kéo tiêu đề), false khi viewer ngắt.
ipcMain.handle('set-window-lock', (_evt, locked) => {
  try {
    mainWindow.setMovable(!locked);
    mainWindow.setResizable(!locked);
    uiLog('win', locked ? 'đã khoá di chuyển/đổi cỡ cửa sổ (có viewer điều khiển).' : 'đã MỞ khoá di chuyển/đổi cỡ cửa sổ.');
  } catch (_) {}
  return { ok: true };
});

// Host renderer owns the WebRTC peer; main owns the socket server and input
// injection. Renderer calls these to run signaling and to inject control.
ipcMain.handle('host-start-signaling', async (_evt, ip) => {
  if (hostServer) hostServer.close();
  // Bơm chạy ở tiến trình riêng (dựng khi renderer load xong). Không tạo injector
  // trên main ở đây nữa — đường main chỉ là fallback, tạo lười khi cần.
  // KHOÁ di chuyển/đổi cỡ cửa sổ chỉ khi CÓ viewer đang điều khiển (xem
  // set-window-lock): viewer có thể vô tình kéo thanh tiêu đề / đổi cỡ cửa sổ này,
  // đưa Windows vào VÒNG LẶP MODAL chạy trên luồng main -> đóng băng. App giờ TỰ
  // chia sẻ ngay khi mở nên KHÔNG khoá ở đây (sẽ khoá cả khi dùng làm viewer); chỉ
  // khoá khi renderer báo có kết nối điều khiển vào.
  // Bind MỌI interface (0.0.0.0) để viewer gõ bất kỳ địa chỉ nào của host
  // (Tailscale / LAN / Wi-Fi) đều tới được signaling. `ip` chỉ dùng để log/hiển thị.
  uiLog('signaling', `Host mở signaling server trên 0.0.0.0:${SIGNALING_PORT} (mọi interface; địa chỉ gợi ý ${ip})…`);
  hostServer = startSignalingServer('0.0.0.0', SIGNALING_PORT, {
    onMessage: (msg) => {
      uiLog('signaling', `<< nhận từ viewer: ${msg && msg.kind}`);
      mainWindow.webContents.send('signaling-in', msg);
    },
    onError: (err) => {
      uiLog('signaling', `lỗi: ${err && err.message || err}`, 'err');
      mainWindow.webContents.send('signaling-error', String(err && err.message || err));
    },
  });
  try {
    await hostServer.ready; // chờ bind thật sự; ném nếu lỗi (vd cổng bận)
    uiLog('signaling', `server sẵn sàng, lắng nghe mọi interface :${SIGNALING_PORT} (viewer có thể gõ ${ip} hoặc IP LAN).`);
    return { ok: true };
  } catch (err) {
    hostServer = null;
    uiLog('signaling', `KHÔNG bind được ${SIGNALING_PORT}: ${err && err.message || err}`, 'err');
    return { ok: false, error: `Không mở được cổng ${SIGNALING_PORT}: ${err && err.message || err}` };
  }
});

ipcMain.on('host-signaling-out', (_evt, msg) => {
  uiLog('signaling', `>> gửi tới viewer: ${msg && msg.kind}`);
  if (hostServer) hostServer.send(msg);
});

// --- Quyền Admin (UIPI) ---
// Bơm input vào cửa sổ quyền CAO (VMware, Task Manager, hộp thoại UAC) đòi tiến
// trình gửi phải elevated. Nếu host chạy quyền thường -> chuột/phím vào các app đó
// bị Windows chặn im lặng (app thường thì vẫn điều khiển được). Phát hiện bằng
// `net session` (chỉ chạy được khi là Admin) rồi cho relaunch elevated một chạm.
let elevatedCache = null;
function checkElevated() {
  if (elevatedCache !== null) return Promise.resolve(elevatedCache);
  return new Promise((resolve) => {
    try {
      require('child_process').execFile('net', ['session'], { windowsHide: true }, (err) => {
        elevatedCache = !err;
        resolve(elevatedCache);
      });
    } catch (_) { elevatedCache = false; resolve(false); }
  });
}
ipcMain.handle('is-elevated', () => checkElevated());
ipcMain.on('relaunch-as-admin', () => {
  try {
    const exe = process.execPath; // Remote Desktop.exe
    // Truyền --relaunched-admin để bản elevated bỏ qua single-instance lock
    // (bản cũ còn giữ lock ~800ms trước khi thoát).
    require('child_process').spawn(
      'powershell.exe',
      ['-NoProfile', '-Command', `Start-Process -FilePath '${exe.replace(/'/g, "''")}' -Verb RunAs -ArgumentList '--relaunched-admin'`],
      { detached: true, stdio: 'ignore', windowsHide: true }
    ).unref();
    isQuitting = true; // cho phép thoát hẳn (không chỉ ẩn xuống khay)
    setTimeout(() => app.quit(), 800); // nhường cổng 47800 cho bản elevated
  } catch (e) {
    uiLog('host', `Không khởi động lại bằng Admin được: ${e && e.message}`, 'err');
  }
});

// Dựng tiến trình bơm riêng (đường chính) và bắc MessagePort nối THẲNG renderer
// host <-> tiến trình bơm. Main chỉ bắc cầu một lần; sau đó sự kiện điều khiển
// không còn đi qua main, nên main có đóng băng (modal loop khi minimize/maximize/
// kéo tiêu đề) thì bơm vẫn chạy. Chỉ dựng một lần.
function setupInjectProcess() {
  if (injectChild) return;
  try {
    injectChild = utilityProcess.fork(path.join(__dirname, 'inject-process.js'));
    injectChild.on('message', (m) => {
      if (m && m.type === 'log') uiLog(m.tag, m.msg, m.level);
    });
    injectChild.on('exit', (code) => {
      uiLog('inject', `tiến trình bơm riêng thoát (code=${code}) — sẽ dùng đường main cũ nếu cần.`, 'err');
      injectChild = null;
    });
    injectChild.on('spawn', () => {
      try {
        const { port1, port2 } = new MessageChannelMain();
        injectChild.postMessage({ type: 'inject-port' }, [port1]);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.postMessage('inject-port', null, [port2]);
        }
        uiLog('inject', 'đã dựng tiến trình bơm riêng + nối MessagePort tới renderer (bơm không qua main).');
      } catch (e) {
        uiLog('inject', `nối MessagePort lỗi: ${e && e.message}`, 'err');
      }
    });
  } catch (e) {
    injectChild = null;
    uiLog('inject', `KHÔNG dựng được tiến trình bơm riêng: ${e && e.message} — dùng đường main cũ.`, 'err');
  }
}

// Fallback: host renderer forward sự kiện điều khiển qua IPC để bơm trên MAIN.
// Chỉ dùng khi MessagePort tới tiến trình bơm riêng chưa sẵn/hỏng (renderer tự
// chọn: có port thì đi thẳng, không thì mới gọi đường này). Hàng đợi: gộp mm liên
// tiếp, xử lý tuần tự (single-flight).
let injectSeq = 0;
const injectQueue = [];
let injectDraining = false;

async function drainInject() {
  injectDraining = true;
  try {
    while (injectQueue.length) {
      const item = injectQueue.shift();
      const { evt, hostW, hostH, bounds, sentAt, seq } = item;
      if (evt && evt.t && evt.t !== 'mm') {
        const gap = sentAt ? Date.now() - sentAt : -1;
        uiLog('inject', `#${seq} thực thi ${evt.t} ${evt.button || evt.code || ''} down=${evt.down} (gapIPC=${gap}ms q=${injectQueue.length})`);
        if (gap > 300) uiLog('inject', `#${seq} ⚠ trễ ${gap}ms — main đang bận/đóng băng?`, 'err');
      }
      await injector.injectControl(evt, hostW, hostH, bounds);
    }
  } finally {
    injectDraining = false;
  }
}

ipcMain.on('inject-control', (_evt, { evt, hostW, hostH, bounds, sentAt }) => {
  if (!injector) {
    // Tạo lười: chỉ xảy ra khi renderer rơi về đường main (port chưa sẵn).
    try {
      injector = createInjector((m) => uiLog('inject', m, 'err'));
      uiLog('inject', 'injector main (fallback) khởi tạo OK.');
    } catch (e) {
      uiLog('inject', `injector fallback lỗi nạp: ${e && e.message}`, 'err');
      return;
    }
  }
  injectSeq++;
  const item = { evt, hostW, hostH, bounds, sentAt, seq: injectSeq };
  // Gộp mm liên tiếp: nếu cuối hàng đã là mm thì thay bằng điểm mới nhất.
  const last = injectQueue[injectQueue.length - 1];
  if (evt && evt.t === 'mm' && last && last.evt && last.evt.t === 'mm') {
    injectQueue[injectQueue.length - 1] = item;
  } else {
    injectQueue.push(item);
  }
  if (!injectDraining) drainInject();
});

ipcMain.handle('capture-screen-source', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen'] });
  return sources.length ? sources[0].id : null;
});

// Nguồn mà getDisplayMedia (chụp không-cursor) sẽ dùng; renderer set trước khi gọi.
let pendingCaptureSourceId = null;
ipcMain.handle('set-capture-source', (_evt, id) => { pendingCaptureSourceId = id; return true; });

// Liệt kê các màn hình (nguồn capture + bounds + thumbnail) để viewer chọn.
ipcMain.handle('list-screens', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen'], thumbnailSize: { width: 240, height: 135 },
  });
  const displays = screen.getAllDisplays();
  return sources.map((s, i) => {
    const d = displays.find((dd) => String(dd.id) === String(s.display_id)) || displays[i] || displays[0];
    let bounds = null;
    if (d) {
      // Electron trả bounds theo DIP; nut-js và video chụp làm việc theo pixel vật
      // lý. Quy đổi bằng scaleFactor để bơm chuột đúng trên màn hình có DPI scaling.
      const sf = d.scaleFactor || 1;
      bounds = {
        x: Math.round(d.bounds.x * sf), y: Math.round(d.bounds.y * sf),
        width: Math.round(d.bounds.width * sf), height: Math.round(d.bounds.height * sf),
      };
    }
    return { id: s.id, name: s.name, bounds, thumbnail: s.thumbnail.toDataURL() };
  });
});

// ---- Native low-level hook ----
let hookStarted = false;
ipcMain.handle('native-hook-available', () => nativeHook.available);
ipcMain.on('native-hook-start', () => {
  if (hookStarted || !nativeHook.available) return;
  hookStarted = true;
  nativeHook.start((evt) => {
    if (mainWindow) mainWindow.webContents.send('native-key', evt);
  });
});
ipcMain.on('native-hook-stop', () => {
  if (!hookStarted) return;
  hookStarted = false;
  try { nativeHook.stop(); } catch {}
});
ipcMain.on('native-hook-suppress', (_evt, on) => nativeHook.setSuppressKeys(on));
ipcMain.on('native-hook-lock', (_evt, on) => nativeHook.setLockInput(on));

// ---- Nhận file ----
ipcMain.on('file-begin', (_evt, { id, name, size }) => fileReceiver.begin(id, name, size));
ipcMain.on('file-chunk', (_evt, { id, buf }) => {
  const p = fileReceiver.chunk(id, buf);
  if (p && mainWindow) mainWindow.webContents.send('file-progress', { id, ...p });
});
ipcMain.on('file-end', (_evt, { id }) => {
  const p = fileReceiver.end(id);
  if (mainWindow) mainWindow.webContents.send('file-done', { id, path: p });
});
ipcMain.handle('open-received-folder', () => shell.openPath(fileReceiver.dir()));

// ---- Clipboard sync ----
ipcMain.on('clip-watch-start', () => {
  clipboardWatch.start((c) => { if (mainWindow) mainWindow.webContents.send('clip-local', c); });
});
ipcMain.on('clip-watch-stop', () => clipboardWatch.stop());
ipcMain.on('clip-apply', (_evt, { kind, data }) => clipboardWatch.apply(kind, data));
ipcMain.handle('read-file-for-send', async (_evt, p) => {
  try {
    const bytes = await fs.promises.readFile(p);
    return { name: path.basename(p), bytes };
  } catch (e) { return null; }
});

// ---- Lưu bản ghi màn hình (.webm) ----
ipcMain.handle('save-recording', async (_evt, bytes) => {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const def = path.join(app.getPath('downloads'), `remote-rec-${ts}.webm`);
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath: def });
  if (canceled || !filePath) return null;
  await fs.promises.writeFile(filePath, Buffer.from(bytes));
  return filePath;
});

// Single-instance: tránh hai bản tranh cổng 47800 khi auto-start + user mở tay.
// Bản elevated (--relaunched-admin) bỏ qua lock vì bản cũ đang tự thoát nhường chỗ.
const skipLock = process.argv.includes('--relaunched-admin');
if (!skipLock && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());
  app.whenReady().then(() => { createWindow(); createTray(); });
}

app.on('will-quit', () => {
  try { nativeHook.stop(); } catch {}
  try { if (hostServer) hostServer.close(); } catch {}
});

// KHÔNG thoát khi "hết cửa sổ": cửa sổ chỉ ẩn xuống khay, app chạy nền tiếp.
// Chỉ thực sự thoát khi user chọn "Thoát hẳn" (isQuitting=true).
app.on('window-all-closed', () => {
  if (isQuitting && process.platform !== 'darwin') app.quit();
});
