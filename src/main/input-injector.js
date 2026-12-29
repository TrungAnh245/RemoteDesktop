'use strict';

const { toHostPixel } = require('../shared/coords');
const { toVirtualDesktop } = require('../shared/display-map');

// Bơm chuột/bàn phím vào máy host bằng @nut-tree-fork/nut-js.
// nut-js được require động trong createInjector để các hàm map thuần (mapButton,
// mapCode) test được mà không cần nạp addon native.

// --- Hàm map thuần, test được ---

// Tên nút chuột (giao thức) -> tên Button của nut-js.
const BUTTON_NAMES = { left: 'LEFT', right: 'RIGHT', middle: 'MIDDLE' };

function mapButton(Button, name) {
  const key = BUTTON_NAMES[name];
  if (!key) throw new Error(`Nút chuột không hợp lệ: ${name}`);
  return Button[key];
}

// KeyboardEvent.code -> tên Key của nut-js. Trả null nếu chưa hỗ trợ.
// Bao phủ chữ, số, phím chức năng, điều hướng và các phím đặc biệt
// (Alt/Meta/Tab...) cần cho forward tổ hợp phím (Task 8).
function codeToKeyName(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3); // KeyA -> A
  if (/^Digit[0-9]$/.test(code)) return 'Num' + code.slice(5); // Digit1 -> Num1
  if (/^Numpad[0-9]$/.test(code)) return 'NumPad' + code.slice(6); // Numpad1 -> NumPad1
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code; // F1..F24
  return SPECIAL_CODE_MAP[code] || null;
}

const SPECIAL_CODE_MAP = {
  Enter: 'Enter', Escape: 'Escape', Backspace: 'Backspace', Tab: 'Tab',
  Space: 'Space', Minus: 'Minus', Equal: 'Equal',
  BracketLeft: 'LeftBracket', BracketRight: 'RightBracket', Backslash: 'Backslash',
  Semicolon: 'Semicolon', Quote: 'Quote', Backquote: 'Grave',
  Comma: 'Comma', Period: 'Period', Slash: 'Slash',
  CapsLock: 'CapsLock',
  ShiftLeft: 'LeftShift', ShiftRight: 'RightShift',
  ControlLeft: 'LeftControl', ControlRight: 'RightControl',
  AltLeft: 'LeftAlt', AltRight: 'RightAlt',
  MetaLeft: 'LeftSuper', MetaRight: 'RightSuper',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  Insert: 'Insert', Delete: 'Delete', PrintScreen: 'Print',
  NumLock: 'NumLock', ScrollLock: 'ScrollLock', Pause: 'Pause', ContextMenu: 'Menu',
  NumpadAdd: 'Add', NumpadSubtract: 'Subtract', NumpadMultiply: 'Multiply',
  NumpadDivide: 'Divide', NumpadDecimal: 'Decimal', NumpadEnter: 'Enter',
  NumpadEqual: 'NumPadEqual',
};

function mapCode(Key, code) {
  const name = codeToKeyName(code);
  if (!name || Key[name] === undefined) return null;
  return Key[name];
}

// --- Injector thật (dùng native nut-js) ---

function createInjector(onError) {
  const nut = require('@nut-tree-fork/nut-js');
  const { mouse, keyboard, Button, Key, Point } = nut;
  mouse.config.autoDelayMs = 0;
  keyboard.config.autoDelayMs = 0;

  async function injectControl(evt, hostW, hostH, bounds) {
    try {
      switch (evt.t) {
        case 'mm': {
          // Có bounds (đa màn hình) -> toạ độ virtual-desktop gồm offset gốc;
          // không có -> giữ hành vi cũ (màn chính).
          const { x, y } = bounds
            ? toVirtualDesktop(evt.x, evt.y, { bounds })
            : toHostPixel(evt.x, evt.y, hostW, hostH);
          await mouse.setPosition(new Point(x, y));
          break;
        }
        case 'mb': {
          const btn = mapButton(Button, evt.button);
          if (evt.down) await mouse.pressButton(btn);
          else await mouse.releaseButton(btn);
          break;
        }
        case 'scroll': {
          if (evt.dy > 0) await mouse.scrollDown(evt.dy);
          else if (evt.dy < 0) await mouse.scrollUp(-evt.dy);
          if (evt.dx > 0) await mouse.scrollRight(evt.dx);
          else if (evt.dx < 0) await mouse.scrollLeft(-evt.dx);
          break;
        }
        case 'key': {
          const key = mapCode(Key, evt.code);
          if (key == null) break;
          if (evt.down) await keyboard.pressKey(key);
          else await keyboard.releaseKey(key);
          break;
        }
      }
    } catch (err) {
      // Một sự kiện lỗi không được làm sập vòng điều khiển.
      const msg = `inject ${evt && evt.t} lỗi: ${err && err.message}`;
      if (onError) onError(msg); else console.error(msg);
    }
  }

  return { injectControl };
}

module.exports = { createInjector, mapButton, mapCode, codeToKeyName };
