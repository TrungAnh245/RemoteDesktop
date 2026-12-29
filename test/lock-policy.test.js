'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { nextLock } = require('../src/shared/lock-policy');

test('meta-on turns lock on', () => {
  assert.strictEqual(nextLock(false, { type: 'meta', on: true }), true);
});

test('meta-off turns lock off', () => {
  assert.strictEqual(nextLock(true, { type: 'meta', on: false }), false);
});

test('connection close always releases the lock', () => {
  assert.strictEqual(nextLock(true, { type: 'connect-close' }), false);
  assert.strictEqual(nextLock(false, { type: 'connect-close' }), false);
});

test('unknown event keeps current state', () => {
  assert.strictEqual(nextLock(true, { type: 'whatever' }), true);
  assert.strictEqual(nextLock(false, { type: 'whatever' }), false);
});
