'use strict';

// UMD: Node (require) + renderer (<script> -> window.VkMap).
// Chuyển Windows virtual-key code (từ addon native hook) -> KeyboardEvent.code,
// để dùng lại giao thức 'key' hiện có (protocol.js + input-injector.js).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.VkMap = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  const MAP = {
    0x08: 'Backspace', 0x09: 'Tab', 0x0d: 'Enter', 0x1b: 'Escape', 0x20: 'Space',
    0x25: 'ArrowLeft', 0x26: 'ArrowUp', 0x27: 'ArrowRight', 0x28: 'ArrowDown',
    0x2d: 'Insert', 0x2e: 'Delete', 0x24: 'Home', 0x23: 'End', 0x21: 'PageUp', 0x22: 'PageDown',
    0x14: 'CapsLock', 0x90: 'NumLock', 0x91: 'ScrollLock', 0x2c: 'PrintScreen', 0x13: 'Pause',
    0xa0: 'ShiftLeft', 0xa1: 'ShiftRight', 0xa2: 'ControlLeft', 0xa3: 'ControlRight',
    0xa4: 'AltLeft', 0xa5: 'AltRight', 0x5b: 'MetaLeft', 0x5c: 'MetaRight', 0x5d: 'ContextMenu',
    0xba: 'Semicolon', 0xbb: 'Equal', 0xbc: 'Comma', 0xbd: 'Minus', 0xbe: 'Period', 0xbf: 'Slash',
    0xc0: 'Backquote', 0xdb: 'BracketLeft', 0xdc: 'Backslash', 0xdd: 'BracketRight', 0xde: 'Quote',
  };
  // A-Z
  for (let vk = 0x41; vk <= 0x5a; vk++) MAP[vk] = 'Key' + String.fromCharCode(vk);
  // 0-9 (hàng số trên)
  for (let vk = 0x30; vk <= 0x39; vk++) MAP[vk] = 'Digit' + String.fromCharCode(vk);
  // F1-F12
  for (let i = 1; i <= 12; i++) MAP[0x6f + i] = 'F' + i;
  // Numpad 0-9 và toán tử
  for (let i = 0; i <= 9; i++) MAP[0x60 + i] = 'Numpad' + i;
  MAP[0x6a] = 'NumpadMultiply'; MAP[0x6b] = 'NumpadAdd';
  MAP[0x6d] = 'NumpadSubtract'; MAP[0x6e] = 'NumpadDecimal'; MAP[0x6f] = 'NumpadDivide';

  exports.vkToCode = function vkToCode(vk) {
    return Object.prototype.hasOwnProperty.call(MAP, vk) ? MAP[vk] : null;
  };

  // Bảng ngược code -> VK, dựng từ MAP (dùng cho agent SYSTEM: cần VK để MapVirtualKey).
  const REV = {};
  for (const vk in MAP) {
    if (Object.prototype.hasOwnProperty.call(MAP, vk)) REV[MAP[vk]] = Number(vk);
  }
  exports.codeToVk = function codeToVk(code) {
    return Object.prototype.hasOwnProperty.call(REV, code) ? REV[code] : null;
  };

  // Phím "extended" của Windows: cần cờ KEYEVENTF_EXTENDEDKEY khi bơm scancode.
  const EXTENDED = new Set([
    'ControlRight', 'AltRight',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
    'NumLock', 'PrintScreen', 'ContextMenu',
    'NumpadEnter', 'NumpadDivide',
    'MetaLeft', 'MetaRight', // phím Windows (⊞): extended key, cần cờ để mở Start
  ]);
  exports.isExtendedCode = function isExtendedCode(code) {
    return EXTENDED.has(code);
  };
});
