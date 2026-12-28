'use strict';

// Renderer classic script. Phụ thuộc global: startHostPeer, startViewerPeer.
(function () {
  const statusEl = document.getElementById('status');
  const pickerEl = document.getElementById('picker');
  const stageEl = document.getElementById('stage');

  function setStatus(text) { statusEl.textContent = text; }
  function showStage() { pickerEl.style.display = 'none'; stageEl.style.display = 'block'; }
  function showPicker() { stageEl.style.display = 'none'; pickerEl.style.display = 'flex'; }

  // Hiển thị IP Tailscale của máy này trên thẻ Host.
  (async () => {
    const ip = await window.api.getTailscaleIp();
    const el = document.getElementById('myip');
    el.textContent = ip
      ? `Địa chỉ Tailscale: ${ip}`
      : 'Không tìm thấy địa chỉ Tailscale — hãy bật Tailscale rồi mở lại.';
  })();

  document.getElementById('btnHost').addEventListener('click', async () => {
    const ip = await window.api.getTailscaleIp();
    if (!ip) { setStatus('Lỗi: không tìm thấy địa chỉ Tailscale. Hãy bật Tailscale.'); return; }
    setStatus(`Đang chia sẻ màn hình. Chờ máy điều khiển kết nối tới ${ip}…`);
    showStage();
    startHostPeer({ setStatus, showPicker, ip });
  });

  document.getElementById('btnViewer').addEventListener('click', () => {
    const ip = document.getElementById('hostIp').value.trim();
    if (!ip) { setStatus('Hãy nhập địa chỉ Tailscale của máy cần điều khiển.'); return; }
    setStatus(`Đang kết nối tới ${ip}…`);
    startViewerPeer({ setStatus, showStage, showPicker, hostIp: ip });
  });
})();
