'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { findTailscaleIp } = require('../src/main/tailscale');

test('trả về IP trong dải CGNAT khi có', () => {
  assert.equal(
    findTailscaleIp({ ts: [{ family: 'IPv4', address: '100.101.102.103', internal: false }] }),
    '100.101.102.103'
  );
});

test('bỏ qua IP LAN ngoài dải', () => {
  assert.equal(
    findTailscaleIp({ eth: [{ family: 'IPv4', address: '192.168.1.5', internal: false }] }),
    null
  );
});

test('null khi không có giao diện', () => {
  assert.equal(findTailscaleIp({}), null);
});

test('không nhầm 100.x ngoài dải CGNAT (100.200.x là public, ngoài /10)', () => {
  assert.equal(
    findTailscaleIp({ x: [{ family: 'IPv4', address: '100.200.0.1', internal: false }] }),
    null
  );
});

test('bỏ qua loopback/internal', () => {
  assert.equal(
    findTailscaleIp({ lo: [{ family: 'IPv4', address: '100.100.100.100', internal: true }] }),
    null
  );
});

test('chấp nhận biên dưới 100.64 và biên trên 100.127', () => {
  assert.equal(
    findTailscaleIp({ a: [{ family: 'IPv4', address: '100.64.0.0', internal: false }] }),
    '100.64.0.0'
  );
  assert.equal(
    findTailscaleIp({ a: [{ family: 'IPv4', address: '100.127.255.255', internal: false }] }),
    '100.127.255.255'
  );
});
