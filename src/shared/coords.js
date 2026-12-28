'use strict';

// Đổi toạ độ chuẩn hoá 0..1 (theo khung video viewer) sang pixel nguyên trên
// màn hình host, kẹp trong biên và làm tròn.
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function toHostPixel(normX, normY, hostW, hostH) {
  const x = clamp(Math.round(normX * hostW), 0, hostW - 1);
  const y = clamp(Math.round(normY * hostH), 0, hostH - 1);
  return { x, y };
}

module.exports = { toHostPixel };
