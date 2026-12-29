'use strict';

const { clipboard, nativeImage } = require('electron');
const { hash, createGuard } = require('../shared/clip-sync');

let timer = null;
const guard = createGuard();
const IMG_EXT = /\.(png|jpe?g|gif|bmp|webp|tiff?)$/i;

// Đọc đường dẫn file ảnh đang nằm trên clipboard (Ctrl+C một file ảnh trong Explorer).
function clipboardImageFile() {
  try {
    const buf = clipboard.readBuffer('FileNameW');
    if (!buf || !buf.length) return null;
    const p = buf.toString('ucs2').replace(/\u0000+$/g, '').split('\u0000')[0];
    if (p && IMG_EXT.test(p)) return p;
  } catch (e) { /* format vắng */ }
  return null;
}

function start(onLocal) {
  stop();
  timer = setInterval(() => {
    try {
      const filePath = clipboardImageFile();
      if (filePath) {
        if (guard.onLocal(hash('file', filePath))) onLocal({ kind: 'file', path: filePath });
        return;
      }
      const img = clipboard.readImage();
      if (!img.isEmpty()) {
        const data = img.toDataURL(); // PNG base64
        if (guard.onLocal(hash('image', data))) onLocal({ kind: 'image', data });
        return;
      }
      const text = clipboard.readText();
      if (text) {
        if (guard.onLocal(hash('text', text))) onLocal({ kind: 'text', data: text });
      }
    } catch (e) { /* bỏ qua một nhịp */ }
  }, 700);
}

function apply(kind, data) {
  if (kind === 'text') {
    clipboard.writeText(data);
    guard.onRemoteWrite(hash('text', data));
  } else if (kind === 'image') {
    clipboard.writeImage(nativeImage.createFromDataURL(data));
    guard.onRemoteWrite(hash('image', data));
  }
}

function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = { start, apply, stop };
