'use strict';

// Tiến trình RIÊNG chỉ để bơm chuột/phím (nut-js), tách khỏi luồng main.
//
// Vì sao: host chia sẻ chính màn hình của nó, nên viewer có thể bấm các nút
// minimize/maximize/close hoặc kéo tiêu đề cửa sổ Remote Desktop. Trên Windows
// những thao tác đó đưa cửa sổ vào VÒNG LẶP MODAL chạy ngay trên luồng main của
// Electron -> đóng băng main vài giây. Nếu bơm chạy trên main, nó kẹt theo
// (log: gapIPC lên tới 4500ms). Ở đây bơm chạy trong tiến trình riêng và renderer
// nói THẲNG tới nó qua MessagePort (không đi qua main), nên main có đóng băng thì
// bơm vẫn chạy bình thường.

const { createInjector } = require('./input-injector');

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

// Hàng đợi: gộp các mm (di chuột) LIÊN TIẾP thành điểm mới nhất để không ngập,
// và xử lý TUẦN TỰ (single-flight). Giữ nguyên thứ tự down/move/up nên kéo-thả
// vẫn đúng.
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
        log('inject', `#${s} thực thi ${evt.t} ${evt.button || evt.code || ''} down=${evt.down} (gapPort=${gap}ms q=${queue.length})`);
        if (gap > 300) log('inject', `#${s} ⚠ trễ ${gap}ms — kênh/port nghẽn?`, 'err');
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
process.parentPort.on('message', (e) => {
  const port = e && e.ports && e.ports[0];
  if (!port) return;
  port.on('message', (ev) => handleEvent(ev.data));
  port.start();
  log('inject', 'đã nối MessagePort tới renderer host — sẵn sàng bơm (không qua main).');
});
