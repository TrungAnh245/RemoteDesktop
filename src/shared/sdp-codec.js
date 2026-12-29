'use strict';

// UMD: Node (require) + renderer (<script> -> window.SdpCodec).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.SdpCodec = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // Đưa payload type của codecName (vd 'H264') lên đầu dòng m=video, giữ nguyên
  // mọi dòng khác. Không tìm thấy codec -> trả sdp gốc không đổi. Parse theo dòng.
  exports.preferCodec = function preferCodec(sdp, codecName) {
    const lines = sdp.split('\r\n');
    const mIdx = lines.findIndex((l) => l.startsWith('m=video'));
    if (mIdx === -1) return sdp;

    // Payload type của codec: từ dòng a=rtpmap:<pt> <codecName>/...
    const re = new RegExp(`^a=rtpmap:(\\d+)\\s+${codecName}/`, 'i');
    const wanted = new Set();
    for (const l of lines) {
      const m = l.match(re);
      if (m) wanted.add(m[1]);
    }
    if (wanted.size === 0) return sdp;

    const parts = lines[mIdx].split(' ');
    const head = parts.slice(0, 3); // "m=video", port, proto
    const pts = parts.slice(3);
    const matched = pts.filter((p) => wanted.has(p));
    const rest = pts.filter((p) => !wanted.has(p));
    lines[mIdx] = [...head, ...matched, ...rest].join(' ');
    return lines.join('\r\n');
  };
});
