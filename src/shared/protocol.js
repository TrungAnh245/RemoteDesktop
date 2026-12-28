'use strict';

// Giao thức sự kiện điều khiển gửi qua WebRTC data channel (viewer -> host).
// Toạ độ chuột chuẩn hoá 0..1 theo khung video; mã phím theo KeyboardEvent.code.
const VALID_TYPES = ['mm', 'mb', 'scroll', 'key'];

function encodeControl(evt) {
  return JSON.stringify(evt);
}

function decodeControl(str) {
  const obj = JSON.parse(str); // ném SyntaxError nếu JSON hỏng
  if (!obj || !VALID_TYPES.includes(obj.t)) {
    throw new Error(`Sự kiện điều khiển không hợp lệ: t=${obj && obj.t}`);
  }
  return obj;
}

module.exports = { encodeControl, decodeControl, VALID_TYPES };
