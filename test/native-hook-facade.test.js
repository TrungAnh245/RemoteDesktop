'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { loadHook } = require('../src/main/native-hook');

test('available:false with safe no-ops when the loader throws', () => {
  const h = loadHook(() => { throw new Error('addon missing'); });
  assert.strictEqual(h.available, false);
  assert.doesNotThrow(() => {
    h.start(() => {});
    h.setSuppressKeys(true);
    h.setLockInput(true);
    h.stop();
  });
});

test('forwards calls when the loader returns a valid addon', () => {
  const calls = [];
  const fake = {
    start: () => calls.push(['start']),
    stop: () => calls.push(['stop']),
    setSuppressKeys: (b) => calls.push(['sup', b]),
    setLockInput: (b) => calls.push(['lock', b]),
  };
  const h = loadHook(() => fake);
  assert.strictEqual(h.available, true);
  h.start(() => {});
  h.setSuppressKeys(true);
  h.setLockInput(false);
  h.stop();
  assert.deepStrictEqual(calls, [['start'], ['sup', true], ['lock', false], ['stop']]);
});

test('treats a loader returning an incomplete object as unavailable', () => {
  const h = loadHook(() => ({ start: () => {} })); // thiếu stop/setSuppressKeys/setLockInput
  assert.strictEqual(h.available, false);
  assert.doesNotThrow(() => h.setLockInput(true));
});
