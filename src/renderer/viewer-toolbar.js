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

    wireAutoHide();
  }

  // Thanh tự ẩn kiểu UltraViewer: thường ẩn khỏi mép trên (không che màn hình host),
  // rê chuột lên dải trên cùng hoặc tay nắm thì trượt xuống; đang mở menu thì giữ.
  function wireAutoHide() {
    const stage = document.getElementById('stage');
    const bar = document.getElementById('viewerToolbar');
    const handle = document.getElementById('toolbarHandle');
    if (!stage || !bar) return;
    let hideTimer = null;
    const menuOpen = () => !!document.querySelector('#viewerToolbar .vb-menu.open');
    const reveal = () => {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      bar.classList.add('revealed');
      if (handle) handle.classList.remove('vis');
    };
    const scheduleHide = () => {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (menuOpen() || bar.matches(':hover')) return;
        bar.classList.remove('revealed');
      }, 500);
    };
    stage.addEventListener('mousemove', (e) => {
      const top = e.clientY - stage.getBoundingClientRect().top;
      if (top <= 6) reveal();                 // sát mép trên -> hiện thanh
      else if (handle && top <= 44) handle.classList.add('vis'); // gần trên -> gợi ý tay nắm
      else if (handle && !bar.classList.contains('revealed')) handle.classList.remove('vis');
    });
    stage.addEventListener('mouseleave', () => { if (handle) handle.classList.remove('vis'); scheduleHide(); });
    bar.addEventListener('mouseenter', reveal);
    bar.addEventListener('mouseleave', scheduleHide);
    if (handle) {
      handle.addEventListener('mouseenter', reveal);
      handle.addEventListener('click', reveal);
    }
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
    bar.classList.add('revealed'); // hiện sẵn lúc vừa kết nối để người dùng thấy, rồi tự ẩn
    setTimeout(() => { if (!bar.matches(':hover')) bar.classList.remove('revealed'); }, 2500);
    const handle = document.getElementById('toolbarHandle');
    if (handle) handle.style.display = 'flex';
  }
  function hide() {
    const bar = document.getElementById('viewerToolbar');
    if (bar) { bar.style.display = 'none'; bar.classList.remove('revealed'); }
    const handle = document.getElementById('toolbarHandle');
    if (handle) { handle.style.display = 'none'; handle.classList.remove('vis'); }
  }

  global.ViewerToolbar = { show, hide, sendQuality, setScreens };
})(window);
