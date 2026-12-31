'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { vkToCode, codeToVk, isExtendedCode } = require('../src/shared/vk-map');

test('maps letters and digits to KeyboardEvent.code', () => {
  assert.strictEqual(vkToCode(0x41), 'KeyA');
  assert.strictEqual(vkToCode(0x5a), 'KeyZ');
  assert.strictEqual(vkToCode(0x30), 'Digit0');
  assert.strictEqual(vkToCode(0x39), 'Digit9');
});

test('maps modifiers with left/right distinction', () => {
  assert.strictEqual(vkToCode(0xa0), 'ShiftLeft');
  assert.strictEqual(vkToCode(0xa1), 'ShiftRight');
  assert.strictEqual(vkToCode(0xa2), 'ControlLeft');
  assert.strictEqual(vkToCode(0xa4), 'AltLeft');
  assert.strictEqual(vkToCode(0x5b), 'MetaLeft');
});

test('maps navigation and special keys', () => {
  assert.strictEqual(vkToCode(0x09), 'Tab');
  assert.strictEqual(vkToCode(0x1b), 'Escape');
  assert.strictEqual(vkToCode(0x0d), 'Enter');
  assert.strictEqual(vkToCode(0x20), 'Space');
  assert.strictEqual(vkToCode(0x25), 'ArrowLeft');
});

test('maps function keys', () => {
  assert.strictEqual(vkToCode(0x70), 'F1');
  assert.strictEqual(vkToCode(0x7b), 'F12');
});

test('returns null for unknown vk codes', () => {
  assert.strictEqual(vkToCode(0x07), null);
});

test('codeToVk inverts letters, digits, modifiers, function keys', () => {
  assert.strictEqual(codeToVk('KeyA'), 0x41);
  assert.strictEqual(codeToVk('KeyZ'), 0x5a);
  assert.strictEqual(codeToVk('Digit0'), 0x30);
  assert.strictEqual(codeToVk('ControlLeft'), 0xa2);
  assert.strictEqual(codeToVk('AltRight'), 0xa5);
  assert.strictEqual(codeToVk('MetaLeft'), 0x5b);
  assert.strictEqual(codeToVk('F1'), 0x70);
  assert.strictEqual(codeToVk('F12'), 0x7b);
  assert.strictEqual(codeToVk('Enter'), 0x0d);
  assert.strictEqual(codeToVk('ArrowLeft'), 0x25);
});

test('codeToVk round-trips every vkToCode mapping', () => {
  for (let vk = 0; vk <= 0xff; vk++) {
    const code = vkToCode(vk);
    if (code) assert.strictEqual(codeToVk(code), vk, `vk 0x${vk.toString(16)} -> ${code} -> back`);
  }
});

test('codeToVk returns null for unknown code', () => {
  assert.strictEqual(codeToVk('NoSuchKey'), null);
});

test('codeToVk maps keys that were previously dropped', () => {
  // NumpadEnter chia sẻ VK_RETURN (0x0d) với Enter nhưng phải gửi được (extended).
  assert.strictEqual(codeToVk('NumpadEnter'), 0x0d);
  assert.strictEqual(isExtendedCode('NumpadEnter'), true);
  // Phím ISO cạnh Shift trái (VK_OEM_102).
  assert.strictEqual(codeToVk('IntlBackslash'), 0xe2);
  // F13..F24 (VK 0x7c..0x87).
  assert.strictEqual(codeToVk('F13'), 0x7c);
  assert.strictEqual(codeToVk('F24'), 0x87);
  // Media / âm lượng (extended keys).
  assert.strictEqual(codeToVk('AudioVolumeMute'), 0xad);
  assert.strictEqual(codeToVk('AudioVolumeDown'), 0xae);
  assert.strictEqual(codeToVk('AudioVolumeUp'), 0xaf);
  assert.strictEqual(codeToVk('MediaTrackNext'), 0xb0);
  assert.strictEqual(codeToVk('MediaTrackPrevious'), 0xb1);
  assert.strictEqual(codeToVk('MediaStop'), 0xb2);
  assert.strictEqual(codeToVk('MediaPlayPause'), 0xb3);
  assert.strictEqual(isExtendedCode('AudioVolumeUp'), true);
  assert.strictEqual(isExtendedCode('MediaPlayPause'), true);
});

test('isExtendedCode flags the Windows extended keys', () => {
  // Phím mở rộng: Ctrl/Alt phải, các phím điều hướng, numpad enter/divide.
  assert.strictEqual(isExtendedCode('ControlRight'), true);
  assert.strictEqual(isExtendedCode('AltRight'), true);
  assert.strictEqual(isExtendedCode('ArrowUp'), true);
  assert.strictEqual(isExtendedCode('Insert'), true);
  assert.strictEqual(isExtendedCode('Delete'), true);
  assert.strictEqual(isExtendedCode('Home'), true);
  assert.strictEqual(isExtendedCode('NumpadEnter'), true);
  assert.strictEqual(isExtendedCode('NumpadDivide'), true);
  // Phím Windows (⊞) là extended key — thiếu cờ thì Start menu không bật.
  assert.strictEqual(isExtendedCode('MetaLeft'), true);
  assert.strictEqual(isExtendedCode('MetaRight'), true);
  // Không mở rộng.
  assert.strictEqual(isExtendedCode('KeyA'), false);
  assert.strictEqual(isExtendedCode('Enter'), false);
  assert.strictEqual(isExtendedCode('ControlLeft'), false);
});
