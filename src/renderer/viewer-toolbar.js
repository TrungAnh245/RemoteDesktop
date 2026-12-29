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
  }

  function show() {
    wire();
    document.getElementById('viewerToolbar').style.display = 'flex';
  }
  function hide() {
    const el = document.getElementById('viewerToolbar');
    if (el) el.style.display = 'none';
  }

  global.ViewerToolbar = { show, hide, sendQuality };
})(window);
