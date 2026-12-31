// Generate a multi-size .ico (DIB/BMP encoded, universally accepted by NSIS)
// from the same indigo-disc logo used by the system-tray icon.
// Usage: node scripts/make-ico.js build/app.ico
const fs = require('fs');
const path = require('path');

// Indigo #4f46e5 → R=0x4f G=0x46 B=0xe5
const R = 0x4f, G = 0x46, B = 0xe5;

function discBGRA(size) {
  const buf = Buffer.alloc(size * size * 4);
  const c = (size - 1) / 2;
  const rad = size * 0.46;
  const rad2 = rad * rad;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - c, dy = y - c;
      const i = (y * size + x) * 4;
      if (dx * dx + dy * dy <= rad2) {
        buf[i] = B; buf[i + 1] = G; buf[i + 2] = R; buf[i + 3] = 0xff;
      } // else transparent (zeros)
    }
  }
  return buf;
}

// Build one ICONDIRENTRY image as a DIB (BITMAPINFOHEADER + BGRA rows bottom-up + AND mask)
function dibForSize(size) {
  const topBGRA = discBGRA(size); // top-down rows
  const rowXor = size * 4;
  const xor = Buffer.alloc(rowXor * size);
  // ICO DIBs are bottom-up: write last source row first
  for (let y = 0; y < size; y++) {
    const src = (size - 1 - y) * rowXor;
    topBGRA.copy(xor, y * rowXor, src, src + rowXor);
  }
  // AND mask: 1bpp, rows padded to 32-bit. All zero = use alpha.
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andMask = Buffer.alloc(andRowBytes * size); // zeros

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);          // biSize
  header.writeInt32LE(size, 4);         // biWidth
  header.writeInt32LE(size * 2, 8);     // biHeight (xor + and)
  header.writeUInt16LE(1, 12);          // biPlanes
  header.writeUInt16LE(32, 14);         // biBitCount
  header.writeUInt32LE(0, 16);          // biCompression = BI_RGB
  header.writeUInt32LE(xor.length + andMask.length, 20); // biSizeImage
  return Buffer.concat([header, xor, andMask]);
}

function buildIco(sizes) {
  const images = sizes.map(dibForSize);
  const count = sizes.length;
  const dir = Buffer.alloc(6 + 16 * count);
  dir.writeUInt16LE(0, 0);     // reserved
  dir.writeUInt16LE(1, 2);     // type = icon
  dir.writeUInt16LE(count, 4); // count
  let offset = 6 + 16 * count;
  sizes.forEach((size, idx) => {
    const e = 6 + idx * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, e + 0); // width
    dir.writeUInt8(size >= 256 ? 0 : size, e + 1); // height
    dir.writeUInt8(0, e + 2);  // colors
    dir.writeUInt8(0, e + 3);  // reserved
    dir.writeUInt16LE(1, e + 4);   // planes
    dir.writeUInt16LE(32, e + 6);  // bitcount
    dir.writeUInt32LE(images[idx].length, e + 8);  // bytes
    dir.writeUInt32LE(offset, e + 12);             // offset
    offset += images[idx].length;
  });
  return Buffer.concat([dir, ...images]);
}

const out = process.argv[2] || 'build/app.ico';
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, buildIco([16, 32, 48, 64]));
console.log('wrote', out, fs.statSync(out).size, 'bytes');
