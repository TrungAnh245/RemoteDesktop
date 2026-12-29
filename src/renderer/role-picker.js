'use strict';

// Renderer classic script. Phụ thuộc global: startHostPeer, startViewerPeer.
(function () {
  const statusEl = document.getElementById('status');
  const pickerEl = document.getElementById('picker');
  const stageEl = document.getElementById('stage');
  const hostActiveEl = document.getElementById('hostActive');

  function setStatus(text) { statusEl.textContent = text; }
  function showStage() { pickerEl.style.display = 'none'; hostActiveEl.style.display = 'none'; stageEl.style.display = 'block'; }
  function showHostActive(info) {
    pickerEl.style.display = 'none'; stageEl.style.display = 'none';
    hostActiveEl.style.display = 'flex';
    if (info) document.getElementById('hostInfo').textContent = info;
  }
  function showPicker() { stageEl.style.display = 'none'; hostActiveEl.style.display = 'none'; pickerEl.style.display = 'flex'; }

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
    showHostActive(`Chờ máy điều khiển kết nối tới ${ip}…`);
    startHostPeer({ setStatus: (t) => { setStatus(t); showHostActive(t); }, showPicker, ip });
  });

  document.getElementById('btnStopHost').addEventListener('click', () => {
    window.location.reload(); // dừng chia sẻ: trả về trạng thái sạch
  });

  document.getElementById('btnChat').addEventListener('click', () => {
    if (window.Chat) window.Chat.toggleOpen();
  });

  document.getElementById('btnViewer').addEventListener('click', () => {
    const ip = document.getElementById('hostIp').value.trim();
    if (!ip) { setStatus('Hãy nhập địa chỉ Tailscale của máy cần điều khiển.'); return; }
    setStatus(`Đang kết nối tới ${ip}…`);
    startViewerPeer({ setStatus, showStage, showPicker, hostIp: ip });
  });
})();
