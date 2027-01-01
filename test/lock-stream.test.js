'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { parseLockStream, FRAME, STATUS } = require('../src/shared/lock-stream');

// Khung: [0xF1][u32 LE len][len byte JPEG]. Trạng thái: [0xF2][u8 locked].
function frameBytes(payload) {
  const h = Buffer.alloc(5);
  h[0] = 0xF1;
  h.writeUInt32LE(payload.length, 1);
  return Buffer.concat([h, Buffer.from(payload)]);
}
function statusBytes(locked) {
  return Buffer.from([0xF2, locked ? 1 : 0]);
}

test('parse một khung JPEG đầy đủ', () => {
  const buf = frameBytes([1, 2, 3, 4]);
  const { messages, rest } = parseLockStream(buf);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, FRAME);
  assert.deepEqual([...messages[0].data], [1, 2, 3, 4]);
  assert.equal(rest.length, 0);
});

test('parse trạng thái khoá/mở', () => {
  const { messages } = parseLockStream(Buffer.concat([statusBytes(true), statusBytes(false)]));
  assert.equal(messages.length, 2);
  assert.equal(messages[0].type, STATUS);
  assert.equal(messages[0].locked, true);
  assert.equal(messages[1].locked, false);
});

test('nhiều thông điệp nối tiếp trong một buffer', () => {
  const buf = Buffer.concat([statusBytes(true), frameBytes([9, 9]), frameBytes([7])]);
  const { messages, rest } = parseLockStream(buf);
  assert.equal(messages.length, 3);
  assert.equal(messages[0].type, STATUS);
  assert.equal(messages[1].type, FRAME);
  assert.deepEqual([...messages[1].data], [9, 9]);
  assert.deepEqual([...messages[2].data], [7]);
  assert.equal(rest.length, 0);
});

test('khung bị cắt đôi -> giữ phần thừa cho lần sau', () => {
  const full = frameBytes([1, 2, 3, 4, 5]);
  const part1 = full.slice(0, 7); // header + 2 byte payload
  const r1 = parseLockStream(part1);
  assert.equal(r1.messages.length, 0);
  assert.equal(r1.rest.length, 7);
  // nối nốt phần còn lại
  const r2 = parseLockStream(Buffer.concat([r1.rest, full.slice(7)]));
  assert.equal(r2.messages.length, 1);
  assert.deepEqual([...r2.messages[0].data], [1, 2, 3, 4, 5]);
  assert.equal(r2.rest.length, 0);
});

test('header chưa đủ (1 byte) -> giữ lại', () => {
  const { messages, rest } = parseLockStream(Buffer.from([0xF1]));
  assert.equal(messages.length, 0);
  assert.equal(rest.length, 1);
});

test('byte rác không khớp magic -> bỏ qua 1 byte và tiếp tục', () => {
  const buf = Buffer.concat([Buffer.from([0x00, 0xAB]), statusBytes(true)]);
  const { messages, rest } = parseLockStream(buf);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, STATUS);
  assert.equal(messages[0].locked, true);
  assert.equal(rest.length, 0);
});
