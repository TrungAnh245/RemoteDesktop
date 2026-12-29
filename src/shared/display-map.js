'use strict';

// UMD: Node (main/test) + renderer. Chuyển toạ độ chuẩn hoá 0..1 của một màn hình
// -> toạ độ virtual-desktop (gồm offset gốc của màn hình đó; màn phụ có thể âm).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.DisplayMap = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // display = { bounds: { x, y, width, height } } (như Electron screen.getAllDisplays()).
  exports.toVirtualDesktop = function toVirtualDesktop(normX, normY, display) {
    const b = display.bounds;
    const x = b.x + Math.round(clamp(normX, 0, 1) * (b.width - 1));
    const y = b.y + Math.round(clamp(normY, 0, 1) * (b.height - 1));
    return {
      x: clamp(x, b.x, b.x + b.width - 1),
      y: clamp(y, b.y, b.y + b.height - 1),
    };
  };
});
