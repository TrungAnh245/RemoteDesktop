'use strict';

// UMD: Node (require, cho test comboToKeys) + renderer (window.KeyHook).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.KeyHook = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // Các tổ hợp phím mà Windows của VIEWER sẽ tự nuốt trước khi tới DOM. Ta
  // đăng ký qua Electron globalShortcut để chặn và chuyển tiếp sang host.
  // Ghi chú hạn chế: globalShortcut báo theo TỔ HỢP (không có nhấn/nhả riêng,
  // không auto-repeat); một vài tổ hợp bị Windows giữ cứng có thể không đăng ký
  // được. Ctrl+Alt+Del không thể bắt (SAS).
  const DEFAULT_SUPPRESS = ['Alt+Tab', 'Super', 'Super+D', 'Super+E', 'Alt+Escape'];

  // Map token tổ hợp -> KeyboardEvent.code.
  const TOKEN_CODE = {
    Alt: 'AltLeft', Control: 'ControlLeft', Ctrl: 'ControlLeft',
    Shift: 'ShiftLeft', Super: 'MetaLeft', Meta: 'MetaLeft',
    Tab: 'Tab', Escape: 'Escape', Esc: 'Escape', Delete: 'Delete',
    Enter: 'Enter', Space: 'Space',
  };

  function tokenToCode(tok) {
    if (TOKEN_CODE[tok]) return TOKEN_CODE[tok];
    if (/^[A-Z]$/.test(tok)) return 'Key' + tok;
    if (/^[0-9]$/.test(tok)) return 'Digit' + tok;
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(tok)) return tok;
    return null;
  }

  // 'Alt+Tab' -> chuỗi sự kiện key: nhấn modifier, nhấn phím chính, nhả phím
  // chính, nhả modifier (thứ tự nhả ngược lại). Thuần, test được.
  function comboToKeys(combo) {
    const tokens = combo.split('+').map((t) => t.trim()).filter(Boolean);
    const codes = tokens.map(tokenToCode);
    if (codes.some((c) => c === null)) return [];
    const seq = [];
    for (const c of codes) seq.push({ t: 'key', code: c, down: true });
    for (let i = codes.length - 1; i >= 0; i--) seq.push({ t: 'key', code: codes[i], down: false });
    return seq;
  }

  // Renderer: bật bắt phím đặc biệt qua main, chuyển tiếp qua send(evt).
  function startKeyHook(send, suppressList) {
    const list = suppressList || DEFAULT_SUPPRESS;
    if (!(typeof window !== 'undefined' && window.api && window.api.enableKeyCapture)) {
      return { stop() {} }; // môi trường không có bridge (vd test)
    }
    window.api.onGlobalShortcut((combo) => {
      for (const evt of comboToKeys(combo)) send(evt);
    });
    window.api.enableKeyCapture(list);
    return {
      stop() { window.api.disableKeyCapture(); },
    };
  }

  exports.DEFAULT_SUPPRESS = DEFAULT_SUPPRESS;
  exports.tokenToCode = tokenToCode;
  exports.comboToKeys = comboToKeys;
  exports.startKeyHook = startKeyHook;
});
