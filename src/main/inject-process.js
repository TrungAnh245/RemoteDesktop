'use strict';

// Tiến trình RIÊNG chỉ để bơm chuột/phím, tách khỏi luồng main.
//
// Vì sao tách: host chia sẻ chính màn hình của nó, nên viewer có thể bấm các nút
// minimize/maximize/close hoặc kéo tiêu đề cửa sổ Remote Desktop. Trên Windows
// những thao tác đó đưa cửa sổ vào VÒNG LẶP MODAL chạy ngay trên luồng main của
// Electron -> đóng băng main vài giây. Nếu bơm chạy trên main, nó kẹt theo. Ở đây
// bơm chạy trong tiến trình riêng và renderer nói THẲNG tới nó qua MessagePort
// (không đi qua main), nên main có đóng băng thì bơm vẫn chạy bình thường.
//
// HAI đường bơm:
//  1. Agent SYSTEM (ưu tiên khi dựng được): launchAgent mượn token winlogon để chạy
//     inject-agent.exe ở mức SYSTEM-trong-phiên; gửi gói nhị phân qua named pipe.
//     Chỉ cách này mới điều khiển được cửa sổ bảo vệ cao (VMware Workstation, UAC).
//  2. nut-js (dự phòng): bơm ngay trong tiến trình này. Dùng khi host không elevated
//     hoặc không dựng được agent. Không chạm được VMware/UAC.

const net = require('net');
const crypto = require('crypto');
const { createInjector } = require('./input-injector');
const { encodePacket } = require('../shared/inject-packet');
const { toHostPixel } = require('../shared/coords');
const { toVirtualDesktop } = require('../shared/display-map');
const { parseLockStream, FRAME, STATUS } = require('../shared/lock-stream');

function log(tag, msg, level) {
  try {
    process.parentPort.postMessage({ type: 'log', tag, msg: String(msg), level: level || 'info' });
  } catch (_) { /* ignore */ }
}

let injector = null;
try {
  injector = createInjector((m) => log('inject', m, 'err'));
  log('inject', 'injector (nut-js) khởi tạo OK trong tiến trình riêng.');
} catch (e) {
  log('inject', `KHÔNG tạo được injector (nut-js lỗi nạp): ${e && e.message}`, 'err');
}

// --- Agent SYSTEM qua named pipe ---
// HAI pipe riêng (không dùng chung handle): pipe INPUT để GHI gói chuột/phím tới
// agent; pipe FRAMES để ĐỌC khung JPEG màn khoá agent gửi về. Tách hướng vì handle
// pipe đồng bộ bên agent serialize I/O theo handle — nếu chung, ReadFile(input) của
// agent sẽ chặn WriteFile(khung). Tên pipe khung = tên input + "-frames".
let agentSocket = null;     // kết nối pipe INPUT tới agent khi đã sẵn sàng
let rendererPort = null;    // MessagePort tới renderer host (gửi khung màn khoá)
let agentServer = null;
let framesServer = null;
let agentTried = false;

// Đọc khung/trạng thái từ pipe FRAMES rồi chuyển sang renderer qua MessagePort.
function wireFramesSocket(sock) {
  log('inject', 'agent nối pipe FRAMES — sẽ nhận khung màn khoá khi host bị khoá.');
  sock.on('error', () => {});
  let lockBuf = Buffer.alloc(0);
  let frameCount = 0;
  sock.on('data', (chunk) => {
    lockBuf = lockBuf.length ? Buffer.concat([lockBuf, chunk]) : chunk;
    const { messages, rest } = parseLockStream(lockBuf);
    lockBuf = rest;
    for (const m of messages) {
      if (m.type === FRAME) {
        frameCount++;
        if (frameCount === 1 || frameCount % 20 === 0) {
          log('inject', `khung màn khoá #${frameCount} từ agent (${m.data.byteLength} byte)${rendererPort ? '' : ' — CHƯA có rendererPort!'}`);
        }
        if (!rendererPort) continue;
        const ab = m.data.buffer.slice(m.data.byteOffset, m.data.byteOffset + m.data.byteLength);
        // KHÔNG transfer ArrayBuffer: MessagePortMain (Electron, phía utilityProcess)
        // chỉ cho transfer MessagePortMain — truyền ArrayBuffer vào transfer list sẽ
        // NÉM lỗi (bị catch nuốt) và khung không bao giờ tới renderer. Để clone copy.
        try { rendererPort.postMessage({ type: 'lock-frame', data: ab }); }
        catch (e) { log('inject', `gửi khung sang renderer lỗi: ${e && e.message}`, 'err'); }
      } else if (m.type === STATUS) {
        log('inject', `agent báo trạng thái khoá=${m.locked ? 1 : 0}`);
        if (!rendererPort) continue;
        try { rendererPort.postMessage({ type: 'lock-status', locked: m.locked }); } catch (_) {}
      }
    }
  });
  sock.on('close', () => { lockBuf = Buffer.alloc(0); });
}

function setupAgent() {
  if (agentTried) return;
  agentTried = true;
  let si;
  try {
    si = require('../../native/system-inject');
  } catch (e) {
    log('inject', `system-inject không nạp được (${e && e.message}) — dùng nut-js.`, 'err');
    return;
  }
  if (!si.available) {
    log('inject', 'addon system-inject không có — dùng nut-js.', 'err');
    return;
  }
  const pipeName = `\\\\.\\pipe\\remotedesktop-inject-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const framesName = `${pipeName}-frames`;

  // Pipe INPUT: agent kết nối để NHẬN gói bơm.
  agentServer = net.createServer((sock) => {
    agentSocket = sock;
    log('inject', 'agent SYSTEM đã kết nối pipe INPUT — bơm mức SYSTEM (điều khiển được cả VMware/UAC).');
    sock.on('error', () => {});
    sock.on('close', () => {
      if (agentSocket === sock) agentSocket = null;
      log('inject', 'agent SYSTEM ngắt pipe — quay về nut-js.', 'err');
    });
  });
  agentServer.on('error', (e) => log('inject', `pipe input lỗi: ${e && e.message}`, 'err'));

  // Pipe FRAMES: agent kết nối để GỬI khung màn khoá.
  framesServer = net.createServer(wireFramesSocket);
  framesServer.on('error', (e) => log('inject', `pipe frames lỗi: ${e && e.message}`, 'err'));

  // Mở pipe FRAMES trước, rồi pipe INPUT, rồi mới chạy agent (để cả hai sẵn sàng).
  framesServer.listen(framesName, () => {
    agentServer.listen(pipeName, () => {
      log('inject', `mở pipe server ${pipeName} (+frames), đang khởi chạy agent SYSTEM…`);
      const r = si.launchAgent(pipeName);
      if (r && r.ok) log('inject', `agent SYSTEM đã chạy (pid=${r.pid}), chờ kết nối pipe…`);
      else log('inject', `không khởi chạy được agent SYSTEM: ${r && r.error} — dùng nut-js.`, 'err');
    });
  });
}

// Tính pixel virtual-desktop cho sự kiện di chuột.
function movePixel(evt, hostW, hostH, bounds) {
  return bounds
    ? toVirtualDesktop(evt.x, evt.y, { bounds })
    : toHostPixel(evt.x, evt.y, hostW, hostH);
}

// --- Hàng đợi: gộp mm liên tiếp, xử lý tuần tự (single-flight) ---
let seq = 0;
const queue = [];
let draining = false;

async function drain() {
  draining = true;
  try {
    while (queue.length) {
      const item = queue.shift();
      const { evt, hostW, hostH, bounds, sentAt, seq: s } = item;
      if (evt && evt.t && evt.t !== 'mm') {
        const gap = sentAt ? Date.now() - sentAt : -1;
        const via = agentSocket ? 'SYSTEM' : 'nut-js';
        log('inject', `#${s} thực thi ${evt.t} ${evt.button || evt.code || ''} down=${evt.down} via=${via} (gapPort=${gap}ms q=${queue.length})`);
        if (gap > 300) log('inject', `#${s} ⚠ trễ ${gap}ms — kênh/port nghẽn?`, 'err');
      }
      // Ưu tiên agent SYSTEM nếu đang kết nối.
      if (agentSocket) {
        const pixel = evt.t === 'mm' ? movePixel(evt, hostW, hostH, bounds) : null;
        const pkt = encodePacket(evt, pixel);
        if (pkt) {
          try { agentSocket.write(pkt); } catch (_) { /* pipe đóng -> lần sau fallback */ }
          continue;
        }
        // pkt null (sự kiện không mã hoá được) -> bỏ qua, không bơm nut-js lặp.
        continue;
      }
      if (injector) await injector.injectControl(evt, hostW, hostH, bounds);
    }
  } finally {
    draining = false;
  }
}

function handleEvent(data) {
  if (!data || !data.evt) return;
  seq++;
  const item = { evt: data.evt, hostW: data.hostW, hostH: data.hostH, bounds: data.bounds, sentAt: data.sentAt, seq };
  const last = queue[queue.length - 1];
  if (data.evt.t === 'mm' && last && last.evt && last.evt.t === 'mm') {
    queue[queue.length - 1] = item; // gộp mm liên tiếp
  } else {
    queue.push(item);
  }
  if (!draining) drain();
}

// Main bắc một MessagePort nối thẳng tới renderer host. Nhận port đó ở đây.
// Port tới = host bắt đầu bị điều khiển -> thử dựng agent SYSTEM ngay.
process.parentPort.on('message', (e) => {
  const port = e && e.ports && e.ports[0];
  if (!port) return;
  rendererPort = port;
  port.on('message', (ev) => handleEvent(ev.data));
  port.start();
  log('inject', 'đã nối MessagePort tới renderer host — sẵn sàng bơm (không qua main).');
  setupAgent();
});
