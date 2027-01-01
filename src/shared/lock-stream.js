'use strict';

// UMD: Node (require) + renderer. Bộ phân tách luồng byte agent->host (qua pipe).
// Thuần, không IO. Giao thức khung hình màn khoá:
//   Khung JPEG:   [0xF1][u32 LE len][len byte]
//   Trạng thái:   [0xF2][u8 locked(0/1)]
// Byte không khớp magic bị bỏ qua từng byte (đồng bộ lại). Phần thừa (thông điệp
// chưa đủ) trả về trong `rest` để ghép với lần nhận sau.
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.LockStream = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  const FRAME = 'frame';
  const STATUS = 'status';
  const MAGIC_FRAME = 0xF1;
  const MAGIC_STATUS = 0xF2;

  function parseLockStream(buf) {
    const messages = [];
    let i = 0;
    const n = buf.length;
    while (i < n) {
      const tag = buf[i];
      if (tag === MAGIC_FRAME) {
        if (i + 5 > n) break;                 // chưa đủ header
        const len = buf.readUInt32LE(i + 1);
        if (i + 5 + len > n) break;           // chưa đủ payload
        messages.push({ type: FRAME, data: buf.slice(i + 5, i + 5 + len) });
        i += 5 + len;
      } else if (tag === MAGIC_STATUS) {
        if (i + 2 > n) break;                 // chưa đủ
        messages.push({ type: STATUS, locked: buf[i + 1] === 1 });
        i += 2;
      } else {
        i += 1;                               // rác: bỏ qua 1 byte, đồng bộ lại
      }
    }
    return { messages, rest: buf.slice(i) };
  }

  exports.FRAME = FRAME;
  exports.STATUS = STATUS;
  exports.MAGIC_FRAME = MAGIC_FRAME;
  exports.MAGIC_STATUS = MAGIC_STATUS;
  exports.parseLockStream = parseLockStream;
});
