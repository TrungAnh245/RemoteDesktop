'use strict';

// Mã hoá sự kiện điều khiển thành gói nhị phân 24 byte cho inject-agent.exe
// (bơm SYSTEM). Khớp struct Packet trong native/system-inject/agent.cc.
//
// Gói (little-endian, 24 byte):
//   u8  type    1=move 2=button 3=scroll 4=key
//   u8  flag    button: 0=left 1=right 2=middle; key: bit0=extended
//   u8  down    1=down 0=up
//   u8  _pad
//   i32 x, y    move: pixel tuyệt đối trên virtual desktop
//   i32 dx, dy  scroll: số nấc (dy>0 cuộn xuống, dx>0 cuộn phải)
//   u16 code    key: mã VK Windows
//   u16 _pad2

const { codeToVk, isExtendedCode } = require('./vk-map');

const PACKET_SIZE = 24;
const BUTTON_FLAG = { left: 0, right: 1, middle: 2 };

// encodePacket(evt, pixel?) -> Buffer(24) hoặc null nếu không mã hoá được.
// pixel = { x, y } pixel virtual-desktop, chỉ cần cho 'mm'.
function encodePacket(evt, pixel) {
  if (!evt) return null;
  const buf = Buffer.alloc(PACKET_SIZE);
  switch (evt.t) {
    case 'mm': {
      if (!pixel) return null;
      buf.writeUInt8(1, 0);
      buf.writeInt32LE(pixel.x | 0, 4);
      buf.writeInt32LE(pixel.y | 0, 8);
      return buf;
    }
    case 'mb': {
      const flag = BUTTON_FLAG[evt.button];
      if (flag === undefined) return null;
      buf.writeUInt8(2, 0);
      buf.writeUInt8(flag, 1);
      buf.writeUInt8(evt.down ? 1 : 0, 2);
      return buf;
    }
    case 'scroll': {
      buf.writeUInt8(3, 0);
      buf.writeInt32LE((evt.dx || 0) | 0, 12);
      buf.writeInt32LE((evt.dy || 0) | 0, 16);
      return buf;
    }
    case 'key': {
      const vk = codeToVk(evt.code);
      if (vk == null) return null;
      buf.writeUInt8(4, 0);
      buf.writeUInt8(isExtendedCode(evt.code) ? 1 : 0, 1);
      buf.writeUInt8(evt.down ? 1 : 0, 2);
      buf.writeUInt16LE(vk, 20);
      return buf;
    }
    default:
      return null;
  }
}

module.exports = { encodePacket, PACKET_SIZE };
