'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { createCandidateBuffer } = require('../src/renderer/ice-queue');

test('candidate trước khi ready được đệm, xả theo thứ tự khi markReady', () => {
  const buf = createCandidateBuffer();
  const applied = [];
  const apply = (c) => applied.push(c);
  buf.offer('c1', apply);
  buf.offer('c2', apply);
  assert.deepEqual(applied, []);
  assert.equal(buf.pendingCount(), 2);
  buf.markReady(apply);
  assert.deepEqual(applied, ['c1', 'c2']);
});

test('candidate sau khi ready áp dụng ngay', () => {
  const buf = createCandidateBuffer();
  const applied = [];
  buf.markReady(() => {});
  buf.offer('c3', (c) => applied.push(c));
  assert.deepEqual(applied, ['c3']);
});
