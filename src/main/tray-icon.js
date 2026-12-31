'use strict';

// Sinh icon khay (tray) dạng BGRA thuần tại runtime — không cần file asset.
// Vẽ một đĩa tròn màu indigo (#4f46e5) trên nền trong suốt; dùng với
// nativeImage.createFromBitmap(buffer, { width, height }).
function buildTrayIconBGRA(size) {
  const buf = Buffer.alloc(size * size * 4); // mặc định 0,0,0,0 (trong suốt)
  const c = (size - 1) / 2;
  const r = size * 0.46;
  const r2 = r * r;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - c;
      const dy = y - c;
      if (dx * dx + dy * dy <= r2) {
        const i = (y * size + x) * 4;
        buf[i] = 0xe5;     // B
        buf[i + 1] = 0x46; // G
        buf[i + 2] = 0x4f; // R
        buf[i + 3] = 0xff; // A
      }
    }
  }
  return buf;
}

module.exports = { buildTrayIconBGRA };
