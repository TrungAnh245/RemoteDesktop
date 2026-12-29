'use strict';

// UMD: Node (test) + renderer (<script> -> window.LockPolicy).
// Quyết định trạng thái khoá input host từ sự kiện. Luôn nhả khi mất kết nối.
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.LockPolicy = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  exports.nextLock = function nextLock(current, event) {
    if (!event) return current;
    if (event.type === 'connect-close') return false;
    if (event.type === 'meta') return !!event.on;
    return current;
  };
});
