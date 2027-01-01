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

  // Số notch cuộn gửi sang host. Chuẩn hoá theo deltaMode (0=pixel, 1=dòng,
  // 2=trang) rồi scale về nấc, ĐỐI XỨNG hai chiều (tránh lệch do Math.round
  // làm tròn -2.5 -> -2 nhưng 2.5 -> 3), tối thiểu ±1 khi khác 0. Chuột thường
  // phát rawY=±100/nấc -> 5 nấc host cho cảm giác cuộn đủ nhanh như AnyDesk.
  function scrollSteps(delta, mode) {
    if (!delta) return 0;
    let px = delta;
    if (mode === 1) px = delta * 16;        // dòng -> px
    else if (mode === 2) px = delta * 400;  // trang -> px
    const mag = Math.max(1, Math.round(Math.abs(px) / 20));
    return px > 0 ? mag : -mag;
  }

  const DOM_BUTTON = { 0: 'left', 1: 'middle', 2: 'right' };

  // Gắn bắt CHUỘT lên <video>; gọi send(evt) theo giao thức.
  // Phím do attachKeyForwarding (engage.js + native hook / DOM fallback) lo.
  function attachControlCapture(video, send) {
    const onMove = (e) => {
      const r = video.getBoundingClientRect();
      const { x, y } = normalizePointer(r, video.videoWidth, video.videoHeight, e.clientX, e.clientY);
      send({ t: 'mm', x, y });
    };
    const onDown = (e) => { e.preventDefault(); send({ t: 'mb', button: DOM_BUTTON[e.button] || 'left', down: true }); };
    const onUp = (e) => { e.preventDefault(); send({ t: 'mb', button: DOM_BUTTON[e.button] || 'left', down: false }); };
    const onWheel = (e) => { e.preventDefault(); send({ t: 'scroll', dx: scrollSteps(e.deltaX, e.deltaMode), dy: scrollSteps(e.deltaY, e.deltaMode) }); };
    const onContext = (e) => e.preventDefault();

    video.addEventListener('mousemove', onMove);
    video.addEventListener('mousedown', onDown);
    video.addEventListener('mouseup', onUp);
    video.addEventListener('wheel', onWheel, { passive: false });
    video.addEventListener('contextmenu', onContext);

    return function detach() {
      video.removeEventListener('mousemove', onMove);
      video.removeEventListener('mousedown', onDown);
      video.removeEventListener('mouseup', onUp);
      video.removeEventListener('wheel', onWheel);
      video.removeEventListener('contextmenu', onContext);
    };
  }

  exports.normalizePointer = normalizePointer;
  exports.scrollSteps = scrollSteps;
  exports.attachControlCapture = attachControlCapture;
});
