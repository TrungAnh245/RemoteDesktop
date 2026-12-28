'use strict';

// UMD: dùng được cả trong Node (require) lẫn renderer (<script> -> window.Protocol).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.Protocol = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // Giao thức sự kiện điều khiển (viewer -> host) qua WebRTC data channel.
  // Toạ độ chuột chuẩn hoá 0..1; mã phím theo KeyboardEvent.code.
  const VALID_TYPES = ['mm', 'mb', 'scroll', 'key'];

  exports.VALID_TYPES = VALID_TYPES;
  exports.encodeControl = function encodeControl(evt) {
    return JSON.stringify(evt);
  };
  exports.decodeControl = function decodeControl(str) {
    const obj = JSON.parse(str); // ném SyntaxError nếu JSON hỏng
    if (!obj || !VALID_TYPES.includes(obj.t)) {
      throw new Error(`Sự kiện điều khiển không hợp lệ: t=${obj && obj.t}`);
    }
    return obj;
  };
});
