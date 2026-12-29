'use strict';

// UMD: Node (main/test) + renderer. Chống vòng lặp echo khi đồng bộ clipboard.
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.ClipSync = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // FNV-1a 32-bit, đủ cho so sánh thay đổi clipboard (không cần bảo mật).
  function hash(kind, data) {
    const s = kind + '\u0000' + (data == null ? '' : String(data));
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  function shouldSend(lastHash, newHash) {
    return lastHash !== newHash;
  }

  // Theo dõi hash đã biết để: (1) chỉ gửi khi clipboard đổi; (2) không gửi lại
  // giá trị vừa ghi do nhận từ xa.
  function createGuard() {
    let last = null;
    return {
      onLocal(h) {
        if (!shouldSend(last, h)) return false;
        last = h;
        return true;
      },
      onRemoteWrite(h) { last = h; },
    };
  }

  exports.hash = hash;
  exports.shouldSend = shouldSend;
  exports.createGuard = createGuard;
});
