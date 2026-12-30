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
    // Chế độ hiển thị: thu vừa (giữ tỉ lệ) / kéo giãn (lấp đầy) / gốc 1:1 (cuộn).
    const vm = document.getElementById('qViewMode');
    if (vm) {
      const applyVM = () => {
        const stage = document.getElementById('stage');
        stage.classList.remove('vm-shrink', 'vm-stretch', 'vm-original');
        stage.classList.add('vm-' + vm.value);
      };
      vm.addEventListener('change', applyVM);
      applyVM();
    }
    // Ẩn con trỏ CỤC BỘ của viewer trên video (thuần CSS, tức thì).
    let hideLocal = false;
    const btnLocal = document.getElementById('btnHideLocalCursor');
    if (btnLocal) btnLocal.addEventListener('click', () => {
      hideLocal = !hideLocal;
      document.getElementById('stage').classList.toggle('hide-local-cursor', hideLocal);
      btnLocal.textContent = hideLocal ? '🖱 Hiện chuột mình' : '🖱 Ẩn chuột mình';
      btnLocal.style.background = hideLocal ? '#3b5ba5' : '';
    });
    // Ẩn con trỏ của HOST khỏi luồng (best-effort: host re-capture không cursor).
    let hideHost = false;
    const btnHost = document.getElementById('btnHideHostCursor');
    if (btnHost) btnHost.addEventListener('click', () => {
      hideHost = !hideHost;
      if (global.__meta) global.__meta.send({ type: 'cursor', hideHost });
      btnHost.textContent = hideHost ? '🖱 Hiện chuột host' : '🖱 Ẩn chuột host';
      btnHost.style.background = hideHost ? '#3b5ba5' : '';
    });

    // Dropdown kiểu UltraViewer: Màn hình / Tùy chọn.
    function closeMenus() {
      document.querySelectorAll('#viewerToolbar .vb-menu').forEach((m) => m.classList.remove('open'));
    }
    [['vbScreenBtn', 'vbScreenMenu'], ['vbOptionsBtn', 'vbOptionsMenu']].forEach(([bid, mid]) => {
      const b = document.getElementById(bid);
      const m = document.getElementById(mid);
      if (!b || !m) return;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasOpen = m.classList.contains('open');
        closeMenus();
        if (!wasOpen) m.classList.add('open');
      });
      m.addEventListener('click', (e) => e.stopPropagation()); // click trong menu không đóng
    });
    document.addEventListener('click', closeMenus); // click ra ngoài -> đóng menu

    const chatBtn = document.getElementById('vbChatBtn');
    if (chatBtn) chatBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (global.Chat) global.Chat.toggleOpen();
    });

    const disc = document.getElementById('btnDisconnect');
    if (disc) disc.addEventListener('click', () => {
      if (global.__viewerDisconnect) global.__viewerDisconnect();
    });

    const logsBtn = document.getElementById('vbLogsBtn');
    if (logsBtn) logsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (global.Logger) global.Logger.toggle();
    });

    wireToggle();
  }

  // Thanh mở/đóng bằng nút: lúc thường chỉ có nút "☰ Công cụ" (không che màn hình host);
  // bấm mới mở thanh, bấm "▴ Thu gọn" thì đóng lại.
  function wireToggle() {
    const bar = document.getElementById('viewerToolbar');
    const handle = document.getElementById('toolbarHandle');
    const collapseBtn = document.getElementById('vbCollapse');
    if (!bar) return;
    const closeMenus = () =>
      document.querySelectorAll('#viewerToolbar .vb-menu').forEach((m) => m.classList.remove('open'));
    const expand = () => {
      bar.classList.add('revealed');
      if (handle) handle.style.display = 'none';
    };
    const collapse = () => {
      closeMenus();
      bar.classList.remove('revealed');
      if (handle) handle.style.display = 'flex';
    };
    if (handle) handle.addEventListener('click', expand);
    if (collapseBtn) collapseBtn.addEventListener('click', (e) => { e.stopPropagation(); collapse(); });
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
    const bar = document.getElementById('viewerToolbar');
    bar.style.display = 'flex';
    bar.classList.remove('revealed'); // bắt đầu thu gọn: chỉ nút ☰, không che màn hình host
    const handle = document.getElementById('toolbarHandle');
    if (handle) handle.style.display = 'flex';
    // Logs đã có trong thanh công cụ -> ẩn nút Logs nổi trên viewer (host vẫn giữ).
    const floatLogs = document.getElementById('btnLogs');
    if (floatLogs) floatLogs.style.display = 'none';
  }
  function hide() {
    const bar = document.getElementById('viewerToolbar');
    if (bar) { bar.style.display = 'none'; bar.classList.remove('revealed'); }
    const handle = document.getElementById('toolbarHandle');
    if (handle) handle.style.display = 'none';
    const floatLogs = document.getElementById('btnLogs');
    if (floatLogs) floatLogs.style.display = '';
  }

  global.ViewerToolbar = { show, hide, sendQuality, setScreens };
})(window);
