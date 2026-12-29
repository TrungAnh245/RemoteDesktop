'use strict';

// UMD: Node (test/main) + renderer (<script> -> window.FileChunker).
// Khung nhị phân cho một khối file: [id uint32][seq uint32][flags uint8][payload].
// flags bit0 = isLast. Nhúng header trong mỗi gói để nhiều file interleave vẫn tách được.
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.FileChunker = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  const HEADER = 9; // 4 + 4 + 1

  exports.frameChunk = function frameChunk(id, seq, isLast, bytes) {
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const out = new Uint8Array(HEADER + payload.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, id >>> 0);
    dv.setUint32(4, seq >>> 0);
    dv.setUint8(8, isLast ? 1 : 0);
    out.set(payload, HEADER);
    return out.buffer;
  };

  exports.parseFrame = function parseFrame(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    return {
      id: dv.getUint32(0),
      seq: dv.getUint32(4),
      isLast: dv.getUint8(8) === 1,
      bytes: u8.slice(HEADER),
    };
  };

  // Tên đích chống đè: thêm " (n)" trước phần mở rộng. exists(path)->bool thuần hoá I/O.
  exports.receivedPath = function receivedPath(dir, name, exists) {
    const base = dir.replace(/[\\/]+$/, '');
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let candidate = `${base}/${name}`;
    let n = 0;
    while (exists(candidate)) {
      n += 1;
      candidate = `${base}/${stem} (${n})${ext}`;
    }
    return candidate;
  };
});
