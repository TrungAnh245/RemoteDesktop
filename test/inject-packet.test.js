'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { encodePacket, PACKET_SIZE } = require('../src/shared/inject-packet');

function unpack(buf) {
  return {
    type: buf.readUInt8(0),
    flag: buf.readUInt8(1),
    down: buf.readUInt8(2),
    x: buf.readInt32LE(4),
    y: buf.readInt32LE(8),
    dx: buf.readInt32LE(12),
    dy: buf.readInt32LE(16),
    code: buf.readUInt16LE(20),
  };
}

test('PACKET_SIZE is 24 bytes', () => {
  assert.strictEqual(PACKET_SIZE, 24);
});

test('encodes mouse move to virtual-desktop pixel coords', () => {
  const buf = encodePacket({ t: 'mm' }, { x: 1920, y: -40 });
  assert.strictEqual(buf.length, 24);
  const p = unpack(buf);
  assert.strictEqual(p.type, 1);
  assert.strictEqual(p.x, 1920);
  assert.strictEqual(p.y, -40);
});

test('encodes left/right/middle button down and up', () => {
  assert.deepStrictEqual(unpack(encodePacket({ t: 'mb', button: 'left', down: true })),
    { type: 2, flag: 0, down: 1, x: 0, y: 0, dx: 0, dy: 0, code: 0 });
  assert.strictEqual(unpack(encodePacket({ t: 'mb', button: 'right', down: false })).flag, 1);
  assert.strictEqual(unpack(encodePacket({ t: 'mb', button: 'middle', down: true })).flag, 2);
  assert.strictEqual(unpack(encodePacket({ t: 'mb', button: 'left', down: false })).down, 0);
});

test('encodes scroll dx/dy', () => {
  const p = unpack(encodePacket({ t: 'scroll', dx: -2, dy: 3 }));
  assert.strictEqual(p.type, 3);
  assert.strictEqual(p.dx, -2);
  assert.strictEqual(p.dy, 3);
});

test('encodes key with VK code and down flag', () => {
  const p = unpack(encodePacket({ t: 'key', code: 'KeyA', down: true }));
  assert.strictEqual(p.type, 4);
  assert.strictEqual(p.code, 0x41);
  assert.strictEqual(p.down, 1);
  assert.strictEqual(p.flag & 1, 0); // KeyA không mở rộng
});

test('sets extended bit for extended keys', () => {
  const p = unpack(encodePacket({ t: 'key', code: 'ArrowUp', down: true }));
  assert.strictEqual(p.code, 0x26);
  assert.strictEqual(p.flag & 1, 1); // mở rộng
});

test('returns null for unknown key code', () => {
  assert.strictEqual(encodePacket({ t: 'key', code: 'NoSuchKey', down: true }), null);
});

test('returns null for unknown event type', () => {
  assert.strictEqual(encodePacket({ t: 'wat' }, { x: 0, y: 0 }), null);
});

test('returns null for move without pixel', () => {
  assert.strictEqual(encodePacket({ t: 'mm' }, null), null);
});
