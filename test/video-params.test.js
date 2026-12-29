'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { buildEncoding } = require('../src/shared/video-params');

test('maps Mbps to bps and keeps valid values', () => {
  assert.deepStrictEqual(buildEncoding({ bitrateMbps: 25, fps: 30, scale: 1 }), {
    maxBitrate: 25_000_000,
    maxFramerate: 30,
    scaleResolutionDownBy: 1,
  });
});

test('clamps bitrate to [1,100] Mbps', () => {
  assert.strictEqual(buildEncoding({ bitrateMbps: 0, fps: 30, scale: 1 }).maxBitrate, 1_000_000);
  assert.strictEqual(buildEncoding({ bitrateMbps: 999, fps: 30, scale: 1 }).maxBitrate, 100_000_000);
});

test('clamps fps to [1,60]', () => {
  assert.strictEqual(buildEncoding({ bitrateMbps: 10, fps: 0, scale: 1 }).maxFramerate, 1);
  assert.strictEqual(buildEncoding({ bitrateMbps: 10, fps: 240, scale: 1 }).maxFramerate, 60);
});

test('clamps scale to [1,4]', () => {
  assert.strictEqual(buildEncoding({ bitrateMbps: 10, fps: 30, scale: 0.1 }).scaleResolutionDownBy, 1);
  assert.strictEqual(buildEncoding({ bitrateMbps: 10, fps: 30, scale: 9 }).scaleResolutionDownBy, 4);
});
