'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { normalize, MAX_LEN } = require('../src/shared/chat-msg');

test('trims and stamps a message', () => {
  const m = normalize('  hello  ', 1234);
  assert.deepStrictEqual(m, { text: 'hello', ts: 1234 });
});

test('returns null for empty or whitespace-only text', () => {
  assert.strictEqual(normalize('', 1), null);
  assert.strictEqual(normalize('   \n\t ', 1), null);
  assert.strictEqual(normalize(null, 1), null);
});

test('truncates overly long text to MAX_LEN', () => {
  const long = 'x'.repeat(MAX_LEN + 50);
  const m = normalize(long, 1);
  assert.strictEqual(m.text.length, MAX_LEN);
});
