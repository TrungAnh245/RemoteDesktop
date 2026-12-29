'use strict';

// Ghi phiên xem phía viewer bằng MediaRecorder trên stream video đang nhận.
(function (global) {
  let rec = null;
  let chunks = [];

  function pickMime() {
    const cands = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    return cands.find((c) => window.MediaRecorder && MediaRecorder.isTypeSupported(c)) || 'video/webm';
  }

  function setUI(on) {
    const b = document.getElementById('btnRecord');
    if (b) { b.textContent = on ? '⏹ Dừng ghi' : '⏺ Ghi'; b.style.background = on ? '#b4524f' : ''; }
  }

  function toggle(video) {
    if (rec && rec.state !== 'inactive') { rec.stop(); return; }
    const stream = video && video.srcObject;
    if (!stream) return;
    chunks = [];
    rec = new MediaRecorder(stream, { mimeType: pickMime() });
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      window.api.saveRecording(buf);
      setUI(false);
    };
    rec.start(1000);
    setUI(true);
  }

  function stop() { if (rec && rec.state !== 'inactive') rec.stop(); }

  global.Recorder = { toggle, stop };
})(window);
