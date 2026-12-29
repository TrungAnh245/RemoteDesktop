'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { toVirtualDesktop } = require('../src/shared/display-map');

const primary = { bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
const secondary = { bounds: { x: -1920, y: 0, width: 1920, height: 1080 } };

test('primary display: center maps to mid pixel', () => {
  assert.deepStrictEqual(toVirtualDesktop(0.5, 0.5, primary), { x: 960, y: 540 });
});

test('primary display: corners clamp inside bounds', () => {
  assert.deepStrictEqual(toVirtualDesktop(0, 0, primary), { x: 0, y: 0 });
  assert.deepStrictEqual(toVirtualDesktop(1, 1, primary), { x: 1919, y: 1079 });
});

test('secondary display at negative origin keeps the offset', () => {
  assert.deepStrictEqual(toVirtualDesktop(0, 0, secondary), { x: -1920, y: 0 });
  assert.deepStrictEqual(toVirtualDesktop(1, 0, secondary), { x: -1, y: 0 });
});

test('out-of-range normalized values clamp to the display edges', () => {
  assert.deepStrictEqual(toVirtualDesktop(-0.5, 2, primary), { x: 0, y: 1079 });
});
