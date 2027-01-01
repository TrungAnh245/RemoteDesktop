'use strict';

// Chat gõ nhanh hai chiều qua kênh meta. Lịch sử trong RAM.
// Phụ thuộc: ChatMsg, global.__meta, global.__engage (viewer).
(function (global) {
  let built = false;
  let listEl, inputEl, boxEl, badgeEl;
  let unread = 0;

  function build() {
    if (built) return;
    built = true;
    boxEl = document.createElement('div');
    boxEl.id = 'chatBox';
    boxEl.innerHTML =
      '<div id="chatList"></div>' +
      '<div id="chatInputRow"><input id="chatInput" placeholder="Nhắn nhanh… (Enter để gửi)" /></div>';
    document.body.appendChild(boxEl);
    listEl = boxEl.querySelector('#chatList');
    inputEl = boxEl.querySelector('#chatInput');

    inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendCurrent(); } });
    // Khi gõ chat (viewer), không nuốt phím để gõ cục bộ.
    inputEl.addEventListener('focus', () => setChatFocus(true));
    inputEl.addEventListener('blur', () => setChatFocus(false));
  }

  function setChatFocus(on) {
    if (global.__engage) global.__engage.onChatFocus(on);
    if (global.__updateSuppress) global.__updateSuppress();
  }

  function addMessage(who, text, mine) {
    build();
    const row = document.createElement('div');
    row.className = 'chat-msg' + (mine ? ' mine' : '');
    row.innerHTML = '<b></b><span></span>';
    row.querySelector('b').textContent = who + ': ';
    row.querySelector('span').textContent = text;
    listEl.appendChild(row);
    listEl.scrollTop = listEl.scrollHeight;
  }

  function sendCurrent() {
    const m = ChatMsg.normalize(inputEl.value);
    if (!m) return;
    if (global.__meta) global.__meta.send({ type: 'chat', text: m.text, ts: m.ts });
    addMessage('Bạn', m.text, true);
    inputEl.value = '';
  }

  function chatBtn() {
    // Viewer dùng nút trên thanh công cụ (vbChatBtn); host dùng nút nổi (btnChat).
    // Chọn nút ĐANG HIỂN THỊ để badge tin chưa đọc hiện đúng chỗ.
    const vb = document.getElementById('vbChatBtn');
    const fl = document.getElementById('btnChat');
    if (vb && vb.offsetParent !== null) return vb;
    if (fl && fl.offsetParent !== null) return fl;
    return vb || fl;
  }

  function bumpBadge() {
    if (boxEl && boxEl.classList.contains('open')) return;
    unread += 1;
    const b = chatBtn();
    if (b) b.textContent = `💬 Chat (${unread})`;
  }

  function toggleOpen() {
    build();
    boxEl.classList.toggle('open');
    if (boxEl.classList.contains('open')) {
      unread = 0;
      const b = chatBtn(); if (b) b.textContent = '💬 Chat';
      inputEl.focus();
    }
  }

  function wireMeta(meta) {
    build();
    meta.on('chat', (m) => { addMessage('Máy kia', m.text, false); bumpBadge(); });
  }

  function reset() {
    if (listEl) listEl.innerHTML = '';
    unread = 0;
    if (boxEl) boxEl.classList.remove('open');
    const b = chatBtn(); if (b) b.textContent = '💬 Chat';
  }

  global.Chat = { wireMeta, toggleOpen, reset };
})(window);
