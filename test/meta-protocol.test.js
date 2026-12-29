'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { encodeMeta, decodeMeta } = require('../src/shared/meta-protocol');

test('encodeMeta then decodeMeta round-trips an object', () => {
  const obj = { type: 'quality', bitrateMbps: 25, fps: 30, scale: 1 };
  const wire = encodeMeta(obj);
  assert.strictEqual(typeof wire, 'string');
  assert.deepStrictEqual(decodeMeta(wire), obj);
});

test('decodeMeta throws when type is missing', () => {
  const wire = JSON.stringify({ bitrateMbps: 10 });
  assert.throws(() => decodeMeta(wire), /type/);
});

test('decodeMeta throws when type is empty string', () => {
  const wire = JSON.stringify({ type: '' });
  assert.throws(() => decodeMeta(wire), /type/);
});

test('decodeMeta throws on malformed JSON', () => {
  assert.throws(() => decodeMeta('{not json'));
});

test('decodeMeta accepts unknown type (open list)', () => {
  const obj = { type: 'something-new', foo: 1 };
  assert.deepStrictEqual(decodeMeta(encodeMeta(obj)), obj);
});
