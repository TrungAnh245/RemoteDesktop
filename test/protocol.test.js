'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { encodeControl, decodeControl } = require('../src/shared/protocol');

function roundtrip(evt) {
  return decodeControl(encodeControl(evt));
}

test('round-trip di chuột', () => {
  assert.deepEqual(roundtrip({ t: 'mm', x: 0.5, y: 0.25 }), { t: 'mm', x: 0.5, y: 0.25 });
});

test('round-trip nút chuột', () => {
  assert.deepEqual(roundtrip({ t: 'mb', button: 'right', down: true }), {
    t: 'mb', button: 'right', down: true,
  });
});

test('round-trip cuộn', () => {
  assert.deepEqual(roundtrip({ t: 'scroll', dx: 0, dy: -3 }), { t: 'scroll', dx: 0, dy: -3 });
});

test('round-trip phím', () => {
  assert.deepEqual(roundtrip({ t: 'key', code: 'KeyA', down: false }), {
    t: 'key', code: 'KeyA', down: false,
  });
});

test('decode ném lỗi với type không hợp lệ', () => {
  assert.throws(() => decodeControl('{"t":"nope"}'));
});

test('decode ném lỗi khi thiếu t', () => {
  assert.throws(() => decodeControl('{}'));
});

test('decode ném lỗi với JSON hỏng', () => {
  assert.throws(() => decodeControl('{not json'));
});
