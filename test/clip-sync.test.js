'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { hash, shouldSend, createGuard, imageFitsMeta, META_IMAGE_LIMIT } = require('../src/shared/clip-sync');

test('hash is deterministic and differs by content', () => {
  assert.strictEqual(hash('text', 'hello'), hash('text', 'hello'));
  assert.notStrictEqual(hash('text', 'hello'), hash('text', 'world'));
  assert.notStrictEqual(hash('text', 'x'), hash('image', 'x'));
});

test('shouldSend is false for equal hashes, true otherwise', () => {
  assert.strictEqual(shouldSend('a', 'a'), false);
  assert.strictEqual(shouldSend('a', 'b'), true);
});

test('guard: local change is sent once, repeated poll is not resent', () => {
  const g = createGuard();
  assert.strictEqual(g.onLocal(hash('text', 'copied')), true);  // gửi
  assert.strictEqual(g.onLocal(hash('text', 'copied')), false); // poll lại, không gửi
});

test('imageFitsMeta: small images go over meta, large ones do not', () => {
  assert.strictEqual(imageFitsMeta(1000), true);
  assert.strictEqual(imageFitsMeta(META_IMAGE_LIMIT - 1), true);
  assert.strictEqual(imageFitsMeta(META_IMAGE_LIMIT + 1), false);
});

test('guard: writing a received value suppresses the echo on next poll', () => {
  const g = createGuard();
  const h = hash('text', 'from-remote');
  g.onRemoteWrite(h);                       // vừa ghi clipboard từ xa
  assert.strictEqual(g.onLocal(h), false);  // poll thấy đúng giá trị đó -> không gửi lại
});
