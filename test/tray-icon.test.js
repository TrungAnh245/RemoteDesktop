'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { buildTrayIconBGRA } = require('../src/main/tray-icon');

test('buildTrayIconBGRA: đúng độ dài buffer size*size*4', () => {
  assert.strictEqual(buildTrayIconBGRA(32).length, 32 * 32 * 4);
  assert.strictEqual(buildTrayIconBGRA(16).length, 16 * 16 * 4);
});

test('buildTrayIconBGRA: tâm đục (alpha 255) màu indigo, góc trong suốt', () => {
  const size = 32;
  const b = buildTrayIconBGRA(size);
  const center = ((size / 2) * size + size / 2) * 4;
  assert.strictEqual(b[center + 3], 255, 'tâm phải đục');
  assert.strictEqual(b[center + 0], 0xe5, 'B');
  assert.strictEqual(b[center + 1], 0x46, 'G');
  assert.strictEqual(b[center + 2], 0x4f, 'R');
  // Góc trên-trái nằm ngoài đĩa -> trong suốt.
  assert.strictEqual(b[3], 0, 'góc phải trong suốt');
});
