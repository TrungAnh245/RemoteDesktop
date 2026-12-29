'use strict';

// Thanh công cụ của viewer khi đang kết nối. Hiện tại: chất lượng/FPS/scale.
// Các task sau mở rộng (chọn màn hình, khoá host, ghi, chat). Gửi qua global.__meta.
(function (global) {
  let wired = false;

  function sendQuality() {
    if (!global.__meta) return;
    const bitrateMbps = Number(document.getElementById('qBitrate').value);
    const fps = Number(document.getElementById('qFps').value);
    const scale = Number(document.getElementById('qScale').value);
    document.getElementById('qBitrateLbl').textContent = `${bitrateMbps} Mbps`;
    global.__meta.send({ type: 'quality', bitrateMbps, fps, scale });
  }

  let lockOn = false;
  function wire() {
    if (wired) return;
    wired = true;
    ['qBitrate', 'qFps', 'qScale'].forEach((id) => {
      document.getElementById(id).addEventListener('input', sendQuality);
      document.getElementById(id).addEventListener('change', sendQuality);
    });
    const lockBtn = document.getElementById('btnLockHost');
    lockBtn.addEventListener('click', () => {
      lockOn = !lockOn;
      if (global.__meta) global.__meta.send({ type: 'lock-input', on: lockOn });
      lockBtn.textContent = lockOn ? '🔓 Mở khoá host' : '🔒 Khoá host';
      lockBtn.style.background = lockOn ? '#b4524f' : '';
    });
    document.getElementById('qScreen').addEventListener('change', (e) => {
      if (global.__meta) global.__meta.send({ type: 'select-screen', id: e.target.value });
    });
    document.getElementById('btnRecord').addEventListener('click', () => {
      if (global.Recorder) global.Recorder.toggle(document.getElementById('remoteVideo'));
    });
  }

  function setScreens(screens) {
    if (!screens || screens.length < 2) return; // chỉ hiện khi có nhiều màn hình
    wire();
    const sel = document.getElementById('qScreen');
    sel.innerHTML = '';
    screens.forEach((s, i) => {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.name || `Màn hình ${i + 1}`;
      sel.appendChild(o);
    });
    document.getElementById('qScreenWrap').style.display = '';
  }

  function show() {
    wire();
    document.getElementById('viewerToolbar').style.display = 'flex';
  }
  function hide() {
    const el = document.getElementById('viewerToolbar');
    if (el) el.style.display = 'none';
  }

  global.ViewerToolbar = { show, hide, sendQuality, setScreens };
})(window);
