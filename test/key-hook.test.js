'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { comboToKeys, tokenToCode } = require('../src/renderer/key-hook');

test('tokenToCode map modifier và phím', () => {
  assert.equal(tokenToCode('Alt'), 'AltLeft');
  assert.equal(tokenToCode('Super'), 'MetaLeft');
  assert.equal(tokenToCode('Tab'), 'Tab');
  assert.equal(tokenToCode('D'), 'KeyD');
  assert.equal(tokenToCode('5'), 'Digit5');
  assert.equal(tokenToCode('F6'), 'F6');
  assert.equal(tokenToCode('??'), null);
});

test('comboToKeys Alt+Tab ra chuỗi nhấn/nhả đúng thứ tự', () => {
  assert.deepEqual(comboToKeys('Alt+Tab'), [
    { t: 'key', code: 'AltLeft', down: true },
    { t: 'key', code: 'Tab', down: true },
    { t: 'key', code: 'Tab', down: false },
    { t: 'key', code: 'AltLeft', down: false },
  ]);
});

test('comboToKeys phím đơn (Super)', () => {
  assert.deepEqual(comboToKeys('Super'), [
    { t: 'key', code: 'MetaLeft', down: true },
    { t: 'key', code: 'MetaLeft', down: false },
  ]);
});

test('comboToKeys trả [] nếu có token không hợp lệ', () => {
  assert.deepEqual(comboToKeys('Alt+??'), []);
});
