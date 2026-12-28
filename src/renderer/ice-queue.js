'use strict';

// UMD: Node (test) + renderer (window.IceQueue).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.IceQueue = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // Đệm ICE candidate đến trước khi remote description được set, để không bị
  // rớt (với iceServers:[] tập candidate vốn thưa nên rớt là mất kết nối).
  function createCandidateBuffer() {
    let ready = false;
    const pending = [];
    return {
      isReady: () => ready,
      // Thêm candidate: áp dụng ngay nếu đã ready, nếu chưa thì đệm.
      offer(c, apply) {
        if (ready) apply(c);
        else pending.push(c);
      },
      // Đánh dấu remote description đã set và xả hết hàng đệm.
      markReady(apply) {
        ready = true;
        while (pending.length) apply(pending.shift());
      },
      pendingCount: () => pending.length,
    };
  }

  exports.createCandidateBuffer = createCandidateBuffer;
});
