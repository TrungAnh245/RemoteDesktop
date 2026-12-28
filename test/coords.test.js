'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { toHostPixel } = require('../src/shared/coords');

test('góc trên trái', () => {
  assert.deepEqual(toHostPixel(0, 0, 1920, 1080), { x: 0, y: 0 });
});

test('góc dưới phải bị kẹp trong biên', () => {
  assert.deepEqual(toHostPixel(1, 1, 1920, 1080), { x: 1919, y: 1079 });
});

test('giữa màn hình', () => {
  assert.deepEqual(toHostPixel(0.5, 0.5, 1920, 1080), { x: 960, y: 540 });
});

test('kẹp giá trị ngoài [0,1]', () => {
  assert.deepEqual(toHostPixel(-0.2, 1.5, 100, 100), { x: 0, y: 99 });
});

test('làm tròn về số nguyên', () => {
  assert.deepEqual(toHostPixel(0.3333, 0.6667, 100, 100), { x: 33, y: 67 });
});
