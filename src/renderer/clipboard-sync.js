'use strict';

// Đồng bộ clipboard hai chiều. Local đổi -> gửi qua meta (text/image) hoặc đẩy
// file ảnh qua kênh file. Nhận -> ghi clipboard (main). Phụ thuộc: window.api,
// FileTransfer, global.__meta.
(function (global) {
  let localWired = false;

  function onLocal(c) {
    if (!global.__meta) return;
    if (c.kind === 'text') global.__meta.send({ type: 'clip-text', data: c.data });
    else if (c.kind === 'image') global.__meta.send({ type: 'clip-image', data: c.data });
    else if (c.kind === 'file') {
      window.api.readFileForSend(c.path).then((r) => {
        if (r) FileTransfer.sendBytes(r.name, new Uint8Array(r.bytes));
      });
    }
  }

  // Gọi khi kênh meta sẵn sàng (cả host lẫn viewer).
  function wireMeta(meta) {
    meta.on('clip-text', (m) => window.api.clipApply({ kind: 'text', data: m.data }));
    meta.on('clip-image', (m) => window.api.clipApply({ kind: 'image', data: m.data }));
  }

  function start() {
    if (!localWired) { localWired = true; window.api.onClipLocal(onLocal); }
    window.api.clipWatchStart();
  }
  function stop() { window.api.clipWatchStop(); }

  global.ClipboardSync = { wireMeta, start, stop };
})(window);
