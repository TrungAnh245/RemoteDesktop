'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { vkToCode } = require('../src/shared/vk-map');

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
