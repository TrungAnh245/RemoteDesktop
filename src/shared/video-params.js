'use strict';

// UMD: Node (require) + renderer (<script> -> window.VideoParams).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.VideoParams = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  function clamp(v, lo, hi) {
    v = Number(v);
    if (!Number.isFinite(v)) return lo;
    return Math.min(hi, Math.max(lo, v));
  }
  // {bitrateMbps, fps, scale} -> RTCRtpEncodingParameters.
  exports.buildEncoding = function buildEncoding({ bitrateMbps, fps, scale }) {
    return {
      maxBitrate: clamp(bitrateMbps, 1, 100) * 1_000_000,
      maxFramerate: clamp(fps, 1, 60),
      scaleResolutionDownBy: clamp(scale, 1, 4),
    };
  };
});
