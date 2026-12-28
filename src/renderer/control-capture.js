'use strict';

// UMD: Node (require, cho test normalizePointer) + renderer (window.ControlCapture).
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.ControlCapture = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // Chuẩn hoá vị trí con trỏ trên <video> (object-fit: contain) về toạ độ 0..1
  // của NỘI DUNG video, bù viền đen (letterbox), kẹp trong [0,1]. Thuần, test được.
  function normalizePointer(rect, videoW, videoH, clientX, clientY) {
    if (!videoW || !videoH || !rect.width || !rect.height) return { x: 0, y: 0 };
    const scale = Math.min(rect.width / videoW, rect.height / videoH);
    const contentW = videoW * scale;
    const contentH = videoH * scale;
    const offsetX = (rect.width - contentW) / 2;
    const offsetY = (rect.height - contentH) / 2;
    const px = clientX - rect.left - offsetX;
    const py = clientY - rect.top - offsetY;
    const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    return { x: clamp01(px / contentW), y: clamp01(py / contentH) };
  }

  // Số notch cuộn: scale deltaY của bánh xe về đơn vị cuộn, giữ hướng, tối
  // thiểu 1 khi khác 0 (gửi ±1 thô khiến cuộn gần như bất động trên host).
  function scrollSteps(delta) {
    const n = Math.round(delta / 40);
    if (n !== 0) return n;
    return delta > 0 ? 1 : delta < 0 ? -1 : 0;
  }

  const DOM_BUTTON = { 0: 'left', 1: 'middle', 2: 'right' };

  // Gắn bắt chuột + phím thường lên <video>; gọi send(evt) theo giao thức.
  // Phím hệ thống đặc biệt (Alt+Tab, phím Windows) do key-hook (Task 8) lo.
  function attachControlCapture(video, send) {
    const onMove = (e) => {
      const r = video.getBoundingClientRect();
      const { x, y } = normalizePointer(r, video.videoWidth, video.videoHeight, e.clientX, e.clientY);
      send({ t: 'mm', x, y });
    };
    const onDown = (e) => { e.preventDefault(); send({ t: 'mb', button: DOM_BUTTON[e.button] || 'left', down: true }); };
    const onUp = (e) => { e.preventDefault(); send({ t: 'mb', button: DOM_BUTTON[e.button] || 'left', down: false }); };
    const onWheel = (e) => { e.preventDefault(); send({ t: 'scroll', dx: scrollSteps(e.deltaX), dy: scrollSteps(e.deltaY) }); };
    const onContext = (e) => e.preventDefault();
    // Bỏ qua auto-repeat: host tự lặp phím khi đang giữ (pressKey không nhả).
    // Cũng tránh Alt kẹt sau Alt+Tab do DOM bắn thêm keydown không có keyup.
    const onKeyDown = (e) => { if (e.repeat) return; e.preventDefault(); send({ t: 'key', code: e.code, down: true }); };
    const onKeyUp = (e) => { e.preventDefault(); send({ t: 'key', code: e.code, down: false }); };

    video.addEventListener('mousemove', onMove);
    video.addEventListener('mousedown', onDown);
    video.addEventListener('mouseup', onUp);
    video.addEventListener('wheel', onWheel, { passive: false });
    video.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return function detach() {
      video.removeEventListener('mousemove', onMove);
      video.removeEventListener('mousedown', onDown);
      video.removeEventListener('mouseup', onUp);
      video.removeEventListener('wheel', onWheel);
      video.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }

  exports.normalizePointer = normalizePointer;
  exports.scrollSteps = scrollSteps;
  exports.attachControlCapture = attachControlCapture;
});
