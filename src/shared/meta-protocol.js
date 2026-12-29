'use strict';

// UMD: dùng được cả trong Node (require) lẫn renderer (<script> -> window.MetaProtocol).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.MetaProtocol = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // Kênh 'meta' (hai chiều): quality, clip-text, clip-image, chat, select-screen,
  // screen-list, lock-input, … Danh sách type là MỞ — chỉ yêu cầu type là chuỗi
  // không rỗng. Tách khỏi 'control' (protocol.js) để file/điều khiển không lẫn nhau.
  exports.encodeMeta = function encodeMeta(obj) {
    return JSON.stringify(obj);
  };
  exports.decodeMeta = function decodeMeta(str) {
    const obj = JSON.parse(str); // ném SyntaxError nếu JSON hỏng
    if (!obj || typeof obj.type !== 'string' || obj.type === '') {
      throw new Error(`Thông điệp meta không hợp lệ: type=${obj && obj.type}`);
    }
    return obj;
  };
});
