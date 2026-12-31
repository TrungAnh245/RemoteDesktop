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

  // Hiển thị MỌI địa chỉ kết nối được (host mở trên mọi interface): Tailscale
  // trước, rồi LAN. Viewer có thể dùng bất kỳ địa chỉ nào trong danh sách.
  (async () => {
    const el = document.getElementById('myip');
    let list = [];
    try { list = (await window.api.getConnectableIps()) || []; } catch (_) {}
    if (!list.length) {
      el.textContent = 'Không tìm thấy địa chỉ IPv4 — kiểm tra mạng/Tailscale rồi mở lại.';
      return;
    }
    const ts = list.filter((x) => x.kind === 'tailscale').map((x) => x.address);
    const lan = list.filter((x) => x.kind === 'lan').map((x) => x.address);
    const lines = [];
    if (ts.length) lines.push(`Tailscale (khuyến nghị): ${ts.join(', ')}`);
    if (lan.length) lines.push(`LAN/khác: ${lan.join(', ')}`);
    el.textContent = `Viewer gõ một trong các địa chỉ này — ${lines.join('  •  ')}`;
  })();

  document.getElementById('btnHost').addEventListener('click', async () => {
    // Host mở trên mọi interface — không cần Tailscale. Lấy địa chỉ gợi ý để hiển
    // thị (Tailscale trước, else LAN); nếu không có IPv4 nào thì mới báo lỗi.
    let list = [];
    try { list = (await window.api.getConnectableIps()) || []; } catch (_) {}
    const ip = list.length ? list[0].address : null;
    if (!ip) { setStatus('Lỗi: không tìm thấy địa chỉ IPv4 nào. Kiểm tra mạng/Tailscale.'); return; }
    const all = list.map((x) => x.address).join(' / ');
    showHostActive(`Chờ máy điều khiển kết nối — địa chỉ: ${all}…`);
    startHostPeer({ setStatus: (t) => { setStatus(t); showHostActive(t); }, showPicker, ip });
    // Cảnh báo nếu chưa chạy quyền Admin (UIPI: không điều khiển được VMware…).
    if (window.api.isElevated) {
      window.api.isElevated().then((elev) => {
        const warn = document.getElementById('adminWarn');
        if (warn) warn.style.display = elev ? 'none' : 'block';
      }).catch(() => {});
    }
  });

  const relaunchBtn = document.getElementById('btnRelaunchAdmin');
  if (relaunchBtn) relaunchBtn.addEventListener('click', () => {
    setStatus('Đang xin quyền Admin… chấp nhận hộp thoại UAC.');
    window.api.relaunchAsAdmin();
  });

  document.getElementById('btnStopHost').addEventListener('click', () => {
    window.location.reload(); // dừng chia sẻ: trả về trạng thái sạch
  });

  document.getElementById('btnChat').addEventListener('click', () => {
    if (window.Chat) window.Chat.toggleOpen();
  });

  let viewerConnecting = false;
  document.getElementById('btnViewer').addEventListener('click', async () => {
    const ip = document.getElementById('hostIp').value.trim();
    if (!ip) { setStatus('Hãy nhập địa chỉ Tailscale của máy cần điều khiển.'); return; }
    if (viewerConnecting) return; // chặn bấm chồng -> tránh dồn nhiều ws/pc
    viewerConnecting = true;
    // Dọn kết nối cũ (nếu còn) để chỉ có DUY NHẤT một ws/pc đang đàm phán.
    if (window.__viewerDisconnect) { try { window.__viewerDisconnect(); } catch (_) {} }
    setStatus(`Đang kết nối tới ${ip}…`);
    try {
      await startViewerPeer({ setStatus, showStage, showPicker, hostIp: ip });
    } finally {
      viewerConnecting = false;
    }
  });
})();
