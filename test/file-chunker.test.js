'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { frameChunk, parseFrame, receivedPath } = require('../src/shared/file-chunker');

function u8(...xs) { return new Uint8Array(xs); }

test('frameChunk -> parseFrame round-trips id, seq, isLast, bytes', () => {
  const buf = frameChunk(7, 3, false, u8(10, 20, 30));
  const f = parseFrame(buf);
  assert.strictEqual(f.id, 7);
  assert.strictEqual(f.seq, 3);
  assert.strictEqual(f.isLast, false);
  assert.deepStrictEqual(Array.from(f.bytes), [10, 20, 30]);
});

test('isLast flag survives round-trip', () => {
  assert.strictEqual(parseFrame(frameChunk(1, 9, true, u8(1))).isLast, true);
});

test('two interleaved files are distinguished by id', () => {
  const a = parseFrame(frameChunk(100, 0, false, u8(1, 2)));
  const b = parseFrame(frameChunk(200, 0, false, u8(3, 4)));
  assert.strictEqual(a.id, 100);
  assert.strictEqual(b.id, 200);
  assert.deepStrictEqual(Array.from(a.bytes), [1, 2]);
  assert.deepStrictEqual(Array.from(b.bytes), [3, 4]);
});

test('receivedPath returns dir/name when no collision', () => {
  const p = receivedPath('/downloads', 'photo.png', () => false);
  assert.strictEqual(p, '/downloads/photo.png');
});

test('receivedPath adds a numbered suffix before the extension on collision', () => {
  const taken = new Set(['/downloads/photo.png', '/downloads/photo (1).png']);
  const p = receivedPath('/downloads', 'photo.png', (x) => taken.has(x));
  assert.strictEqual(p, '/downloads/photo (2).png');
});

test('receivedPath handles names without extension', () => {
  const taken = new Set(['/downloads/README']);
  const p = receivedPath('/downloads', 'README', (x) => taken.has(x));
  assert.strictEqual(p, '/downloads/README (1)');
});
