'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { createEngageState } = require('../src/renderer/engage');

test('starts not engaged and not suppressing', () => {
  const s = createEngageState();
  assert.strictEqual(s.isEngaged(), false);
  assert.strictEqual(s.shouldSuppress(), false);
});

test('clicking the video engages and suppresses', () => {
  const s = createEngageState();
  s.onVideoClick();
  assert.strictEqual(s.isEngaged(), true);
  assert.strictEqual(s.shouldSuppress(), true);
});

test('typing in chat while engaged stops suppression (keys stay local)', () => {
  const s = createEngageState();
  s.onVideoClick();
  s.onChatFocus(true);
  assert.strictEqual(s.isEngaged(), true);
  assert.strictEqual(s.shouldSuppress(), false);
  s.onChatFocus(false);
  assert.strictEqual(s.shouldSuppress(), true);
});

test('clicking outside releases engagement', () => {
  const s = createEngageState();
  s.onVideoClick();
  s.onOutsideClick();
  assert.strictEqual(s.isEngaged(), false);
  assert.strictEqual(s.shouldSuppress(), false);
});
