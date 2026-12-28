'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { Button, Key } = require('@nut-tree-fork/nut-js');
const { mapButton, mapCode, codeToKeyName } = require('../src/main/input-injector');

test('mapButton cho các nút hợp lệ', () => {
  assert.equal(mapButton(Button, 'left'), Button.LEFT);
  assert.equal(mapButton(Button, 'right'), Button.RIGHT);
  assert.equal(mapButton(Button, 'middle'), Button.MIDDLE);
});

test('mapButton ném lỗi với nút không hợp lệ', () => {
  assert.throws(() => mapButton(Button, 'x'));
});

test('mapCode cho chữ và số', () => {
  assert.equal(mapCode(Key, 'KeyA'), Key.A);
  assert.equal(mapCode(Key, 'Digit1'), Key.Num1);
});

test('mapCode cho phím đặc biệt cần forward (Alt, Meta/Win, Tab)', () => {
  assert.equal(mapCode(Key, 'AltLeft'), Key.LeftAlt);
  assert.equal(mapCode(Key, 'MetaLeft'), Key.LeftSuper);
  assert.equal(mapCode(Key, 'Tab'), Key.Tab);
});

test('mapCode trả null cho code không biết', () => {
  assert.equal(mapCode(Key, 'Unknown999'), null);
});

test('codeToKeyName thuần (không cần enum)', () => {
  assert.equal(codeToKeyName('KeyZ'), 'Z');
  assert.equal(codeToKeyName('F5'), 'F5');
  assert.equal(codeToKeyName('ArrowUp'), 'Up');
  assert.equal(codeToKeyName('Nope'), null);
});
