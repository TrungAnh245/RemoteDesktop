'use strict';

// Logger real-time hiển thị trong tab Logs. Thu: lời gọi Logger.*, console.*,
// và log đẩy từ tiến trình chính (window.api.onLog). Có nút Copy để dán cho người hỗ trợ.
(function (global) {
  const MAX = 800;
  const entries = [];
  let listEl = null;
  let panelEl = null;

  function ts() {
    const d = new Date();
    return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
  }

  function renderOne(e) {
    if (!listEl) return;
    const div = document.createElement('div');
    div.className = 'log-line log-' + e.level;
    div.textContent = `${e.t} [${e.tag}] ${e.msg}`;
    const atBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 60;
    listEl.appendChild(div);
    if (atBottom) listEl.scrollTop = listEl.scrollHeight;
  }

  function add(level, tag, msg) {
    const e = { t: ts(), level: level || 'info', tag: tag || 'app', msg: String(msg) };
    entries.push(e);
    if (entries.length > MAX) entries.shift();
    renderOne(e);
  }

  const Logger = {
    log: (tag, msg) => add('info', tag, msg),
    warn: (tag, msg) => add('warn', tag, msg),
    err: (tag, msg) => add('err', tag, msg),
    clear: () => { entries.length = 0; if (listEl) listEl.innerHTML = ''; },
    dump: () => entries.map((e) => `${e.t} [${e.tag}] ${e.msg}`).join('\n'),
    toggle: (force) => {
      if (!panelEl) return;
      const show = force === undefined ? panelEl.style.display === 'none' : force;
      panelEl.style.display = show ? 'flex' : 'none';
    },
  };
  global.Logger = Logger;

  // Soi gương console để bắt mọi warn/error sẵn có (vd native hook).
  ['log', 'warn', 'error'].forEach((k) => {
    const orig = console[k] ? console[k].bind(console) : function () {};
    console[k] = (...a) => {
      try { add(k === 'error' ? 'err' : k === 'warn' ? 'warn' : 'info', 'console', a.join(' ')); } catch (_) {}
      orig(...a);
    };
  });

  // Log đẩy từ tiến trình chính.
  try {
    if (global.api && typeof global.api.onLog === 'function') {
      global.api.onLog((d) => add(d.level || 'info', d.tag || 'main', d.msg));
    }
  } catch (_) {}

  // Nối UI khi DOM sẵn sàng (script đặt cuối body nên phần tử đã tồn tại).
  function wire() {
    panelEl = document.getElementById('logPanel');
    listEl = document.getElementById('logList');
    const btn = document.getElementById('btnLogs');
    const btnCopy = document.getElementById('btnLogCopy');
    const btnClear = document.getElementById('btnLogClear');
    const btnClose = document.getElementById('btnLogClose');
    if (btn) btn.addEventListener('click', () => Logger.toggle());
    if (btnClose) btnClose.addEventListener('click', () => Logger.toggle(false));
    if (btnClear) btnClear.addEventListener('click', () => Logger.clear());
    if (btnCopy) {
      btnCopy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(Logger.dump()); btnCopy.textContent = 'Đã copy ✓'; }
        catch (_) { btnCopy.textContent = 'Copy lỗi'; }
        setTimeout(() => { btnCopy.textContent = 'Copy'; }, 1500);
      });
    }
    if (listEl) { listEl.innerHTML = ''; entries.forEach(renderOne); }
    add('info', 'logger', 'Tab Logs sẵn sàng.');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})(typeof window !== 'undefined' ? window : globalThis);
