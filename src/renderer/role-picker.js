'use strict';

// Renderer classic script. Phụ thuộc global: startHostPeer, startViewerPeer.
(function () {
  const statusEl = document.getElementById('status');
  const pickerEl = document.getElementById('picker');
  const stageEl = document.getElementById('stage');
  const hostShareStatusEl = document.getElementById('hostShareStatus');

  function setStatus(text) { statusEl.textContent = text; }
  // Host TỰ chia sẻ ngay khi mở app: trạng thái host hiện ngay trong thẻ Host của
  // màn picker (không còn màn "hostActive" riêng). Viewer vẫn dùng thẻ Kết nối bên
  // cạnh để điều khiển máy khác — host vẫn chia sẻ nền, hai việc chạy song song.
  function setHostStatus(text) { if (hostShareStatusEl && text) hostShareStatusEl.textContent = text; }
  function showStage() { pickerEl.style.display = 'none'; stageEl.style.display = 'block'; }
  function showPicker() { stageEl.style.display = 'none'; pickerEl.style.display = 'flex'; }

  // Lấy địa chỉ + TỰ BẬT chia sẻ (host) ngay khi mở app. Host mở trên mọi
  // interface nên chỉ cần có IPv4 bất kỳ. Không cần nút "Bắt đầu chia sẻ".
  let hostStarted = false;
  async function autoStartHost() {
    if (hostStarted) return;
    const el = document.getElementById('myip');
    let list = [];
    try { list = (await window.api.getConnectableIps()) || []; } catch (_) {}
    if (!list.length) {
      el.textContent = 'Không tìm thấy địa chỉ IPv4 — kiểm tra mạng/Tailscale rồi mở lại.';
      setHostStatus('⚠ Chưa chia sẻ được: không có địa chỉ IPv4.');
      return;
    }
    const ts = list.filter((x) => x.kind === 'tailscale').map((x) => x.address);
    const lan = list.filter((x) => x.kind === 'lan').map((x) => x.address);
    const lines = [];
    if (ts.length) lines.push(`Tailscale (khuyến nghị): ${ts.join(', ')}`);
    if (lan.length) lines.push(`LAN/khác: ${lan.join(', ')}`);
    el.textContent = `Viewer gõ một trong các địa chỉ này — ${lines.join('  •  ')}`;

    hostStarted = true;
    const ip = list[0].address;
    setHostStatus('🟢 Đang chia sẻ — chờ máy điều khiển kết nối…');
    startHostPeer({ setStatus: (t) => { setStatus(t); setHostStatus(t); }, showPicker, ip });
    // Cảnh báo nếu chưa chạy quyền Admin (UIPI: không điều khiển được VMware…).
    if (window.api.isElevated) {
      window.api.isElevated().then((elev) => {
        const warn = document.getElementById('adminWarn');
        if (warn) warn.style.display = elev ? 'none' : 'block';
      }).catch(() => {});
    }
  }
  autoStartHost();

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

  const hostIpInput = document.getElementById('hostIp');
  const addrBookEl = document.getElementById('addrBook');
  const hostIpList = document.getElementById('hostIpList');

  let viewerConnecting = false;
  async function connectTo(ip) {
    ip = String(ip || '').trim();
    if (!ip) { setStatus('Hãy nhập địa chỉ của máy cần điều khiển.'); return; }
    if (viewerConnecting) return; // chặn bấm chồng -> tránh dồn nhiều ws/pc
    viewerConnecting = true;
    // Dọn kết nối cũ (nếu còn) để chỉ có DUY NHẤT một ws/pc đang đàm phán.
    if (window.__viewerDisconnect) { try { window.__viewerDisconnect(); } catch (_) {} }
    setStatus(`Đang kết nối tới ${ip}…`);
    // Lưu vào sổ địa chỉ ngay khi thử (đây là "lịch sử host" người dùng muốn).
    try { if (window.api.addressBook) { await window.api.addressBook.add(ip); renderAddrBook(); } } catch (_) {}
    try {
      await startViewerPeer({ setStatus, showStage, showPicker, hostIp: ip });
    } finally {
      viewerConnecting = false;
    }
  }

  document.getElementById('btnViewer').addEventListener('click', () => connectTo(hostIpInput.value));
  hostIpInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') connectTo(hostIpInput.value); });

  // ---- Sổ địa chỉ host (lịch sử) ----
  function fmtAgo(ts) {
    const s = Math.max(0, Math.floor((Date.now() - (ts || 0)) / 1000));
    if (s < 60) return 'vừa xong';
    const m = Math.floor(s / 60); if (m < 60) return `${m} phút trước`;
    const h = Math.floor(m / 60); if (h < 24) return `${h} giờ trước`;
    return `${Math.floor(h / 24)} ngày trước`;
  }
  function iconBtn(ch, title) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = ch; b.title = title;
    b.style.cssText = 'background:transparent;border:0;color:#9aa4bd;cursor:pointer;font-size:14px;padding:2px 5px;line-height:1;';
    return b;
  }
  function startRename(row, e) {
    const inp = document.createElement('input');
    inp.value = e.name || '';
    inp.placeholder = `Tên gợi nhớ cho ${e.address}`;
    inp.style.cssText = 'flex:1;background:#11151f;border:1px solid #2a3042;color:#dfe4f0;border-radius:4px;padding:4px 6px;';
    let done = false;
    const save = async () => {
      if (done) return; done = true;
      try { await window.api.addressBook.rename(e.address, inp.value.trim()); } catch (_) {}
      renderAddrBook();
    };
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') save();
      else if (ev.key === 'Escape') { done = true; renderAddrBook(); }
    });
    inp.addEventListener('blur', save);
    row.textContent = ''; row.appendChild(inp); inp.focus();
  }
  function rowFor(e) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 8px;background:#1b2030;border:1px solid #2a3042;border-radius:6px;';
    const main = document.createElement('button');
    main.type = 'button'; main.title = 'Bấm để kết nối';
    main.style.cssText = 'flex:1;text-align:left;background:transparent;border:0;color:#dfe4f0;cursor:pointer;padding:0;display:flex;align-items:baseline;gap:8px;overflow:hidden;';
    const label = document.createElement('span');
    label.textContent = e.name || e.address; // textContent: không chèn HTML
    label.style.cssText = 'font-weight:600;white-space:nowrap;';
    main.appendChild(label);
    if (e.name) {
      const addr = document.createElement('span');
      addr.textContent = e.address; addr.style.cssText = 'opacity:.6;';
      main.appendChild(addr);
    }
    const ago = document.createElement('span');
    ago.textContent = fmtAgo(e.lastUsed); ago.style.cssText = 'opacity:.45;font-size:12px;margin-left:auto;';
    main.appendChild(ago);
    main.addEventListener('click', () => { hostIpInput.value = e.address; connectTo(e.address); });
    const rename = iconBtn('✎', 'Đổi tên gợi nhớ');
    rename.addEventListener('click', () => startRename(row, e));
    const del = iconBtn('✕', 'Xoá khỏi sổ');
    del.addEventListener('click', async () => { try { await window.api.addressBook.remove(e.address); } catch (_) {} renderAddrBook(); });
    row.append(main, rename, del);
    return row;
  }
  async function renderAddrBook() {
    if (!window.api.addressBook || !addrBookEl) return;
    let entries = [];
    try { entries = (await window.api.addressBook.get()) || []; } catch (_) {}
    hostIpList.textContent = '';
    entries.forEach((e) => {
      const o = document.createElement('option');
      o.value = e.address; if (e.name) o.label = e.name;
      hostIpList.appendChild(o);
    });
    addrBookEl.textContent = '';
    entries.forEach((e) => addrBookEl.appendChild(rowFor(e)));
  }
  renderAddrBook();
})();
