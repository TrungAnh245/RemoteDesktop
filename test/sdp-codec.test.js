'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { preferCodec } = require('../src/shared/sdp-codec');

const SDP = [
  'v=0',
  'o=- 123 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'm=video 9 UDP/TLS/RTP/SAVPF 96 97 98 100 102 127',
  'c=IN IP4 0.0.0.0',
  'a=rtpmap:96 VP8/90000',
  'a=rtpmap:97 rtx/90000',
  'a=rtpmap:98 H264/90000',
  'a=rtpmap:100 H264/90000',
  'a=rtpmap:102 VP9/90000',
  'a=rtpmap:127 red/90000',
  '',
].join('\r\n');

function mLine(sdp) {
  return sdp.split('\r\n').find((l) => l.startsWith('m=video'));
}

test('moves H264 payloads to the front of m=video', () => {
  const out = preferCodec(SDP, 'H264');
  assert.strictEqual(mLine(out), 'm=video 9 UDP/TLS/RTP/SAVPF 98 100 96 97 102 127');
});

test('keeps every other line and line count unchanged', () => {
  const out = preferCodec(SDP, 'H264');
  assert.strictEqual(out.split('\r\n').length, SDP.split('\r\n').length);
  assert.ok(out.includes('a=rtpmap:98 H264/90000'));
  assert.ok(out.includes('o=- 123 2 IN IP4 127.0.0.1'));
  assert.ok(out.includes('c=IN IP4 0.0.0.0'));
});

test('returns sdp unchanged when codec is absent', () => {
  const out = preferCodec(SDP, 'AV1');
  assert.strictEqual(out, SDP);
});

test('is idempotent', () => {
  const once = preferCodec(SDP, 'H264');
  const twice = preferCodec(once, 'H264');
  assert.strictEqual(twice, once);
});
