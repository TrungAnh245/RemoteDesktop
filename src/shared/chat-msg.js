'use strict';

// UMD: Node (test) + renderer (<script> -> window.ChatMsg).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.ChatMsg = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  const MAX_LEN = 1000;
  exports.MAX_LEN = MAX_LEN;
  // Chuẩn hoá tin chat: cắt khoảng trắng, bỏ tin rỗng (null), giới hạn độ dài.
  exports.normalize = function normalize(text, now) {
    const t = (text == null ? '' : String(text)).trim();
    if (!t) return null;
    return { text: t.slice(0, MAX_LEN), ts: now == null ? Date.now() : now };
  };
});
