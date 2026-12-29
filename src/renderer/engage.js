'use strict';

// UMD: Node (test) + renderer (<script> -> window.Engage).
// Trạng thái "engaged" kiểu AnyDesk: click vào video -> bám (phím gửi host),
// click ra ngoài -> nhả. Đang gõ chat thì không nuốt phím (để gõ cục bộ).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.Engage = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  exports.createEngageState = function createEngageState() {
    let engaged = false;
    let chatFocused = false;
    return {
      onVideoClick() { engaged = true; },
      onOutsideClick() { engaged = false; },
      onChatFocus(b) { chatFocused = !!b; },
      isEngaged() { return engaged; },
      shouldSuppress() { return engaged && !chatFocused; },
    };
  };
});
