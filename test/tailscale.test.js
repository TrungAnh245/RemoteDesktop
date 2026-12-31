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

const { listConnectableIps } = require('../src/main/tailscale');

test('listConnectableIps: Tailscale đứng trước, rồi LAN; bỏ internal/link-local/IPv6', () => {
  const ifaces = {
    eth: [
      { family: 'IPv4', address: '192.168.1.5', internal: false },
      { family: 'IPv6', address: 'fe80::1', internal: false },
    ],
    ts: [{ family: 'IPv4', address: '100.101.102.103', internal: false }],
    lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    ll: [{ family: 'IPv4', address: '169.254.1.1', internal: false }],
  };
  const list = listConnectableIps(ifaces);
  assert.deepStrictEqual(list, [
    { address: '100.101.102.103', kind: 'tailscale' },
    { address: '192.168.1.5', kind: 'lan' },
  ]);
});

test('listConnectableIps: rỗng khi không có IPv4 dùng được', () => {
  assert.deepStrictEqual(listConnectableIps({ lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }] }), []);
});
