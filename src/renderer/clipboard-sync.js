'use strict';

// Đồng bộ clipboard hai chiều. Local đổi -> gửi qua meta (text/image) hoặc đẩy
// file ảnh qua kênh file. Nhận -> ghi clipboard (main). Phụ thuộc: window.api,
// FileTransfer, global.__meta.
(function (global) {
  let localWired = false;

  function dataUrlToBytes(dataUrl) {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function onLocal(c) {
    if (!global.__meta) return;
    if (c.kind === 'text') {
      global.__meta.send({ type: 'clip-text', data: c.data });
    } else if (c.kind === 'image') {
      // Ảnh nhỏ qua meta; ảnh lớn (screenshot) đẩy qua kênh file để không vượt
      // maxMessageSize của data channel.
      if (ClipSync.imageFitsMeta(c.data.length)) {
        global.__meta.send({ type: 'clip-image', data: c.data });
      } else {
        FileTransfer.sendBytes('clipboard.png', dataUrlToBytes(c.data));
      }
    } else if (c.kind === 'file') {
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
