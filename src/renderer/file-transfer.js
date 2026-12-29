'use strict';

// Truyền file hai chiều qua kênh 'file' (ordered). Kéo-thả để gửi; nhận thì relay
// về main ghi đĩa. Phụ thuộc global: FileChunker, window.api.
(function (global) {
  const CHUNK = 16 * 1024;
  const LOW = 256 * 1024;   // ngưỡng backpressure
  const HIGH = 4 * 1024 * 1024; // dừng đọc khi bufferedAmount vượt
  let activeChannel = null;
  let dropWired = false;
  let nextId = 1;

  function waitDrain(ch) {
    return new Promise((res) => {
      if (ch.bufferedAmount < HIGH) return res();
      const h = () => { ch.removeEventListener('bufferedamountlow', h); res(); };
      ch.addEventListener('bufferedamountlow', h);
    });
  }

  async function sendFile(ch, file) {
    const id = nextId++;
    ch.send(JSON.stringify({ k: 'begin', id, name: file.name, size: file.size }));
    addRow(id, `Đang gửi ${file.name}`, file.size);
    let seq = 0;
    for (let off = 0; off < file.size; off += CHUNK) {
      const buf = await file.slice(off, off + CHUNK).arrayBuffer();
      const isLast = off + CHUNK >= file.size;
      await waitDrain(ch); // dừng ĐỌC file khi kênh đầy
      ch.send(FileChunker.frameChunk(id, seq++, isLast, new Uint8Array(buf)));
      updateRow(id, Math.min(off + CHUNK, file.size), file.size);
    }
    ch.send(JSON.stringify({ k: 'end', id }));
    doneRow(id, `Đã gửi ${file.name}`);
  }

  function onMessage(m) {
    if (typeof m.data === 'string') {
      let o; try { o = JSON.parse(m.data); } catch { return; }
      if (o.k === 'begin') { window.api.fileBegin({ id: o.id, name: o.name, size: o.size }); addRow('r' + o.id, `Đang nhận ${o.name}`, o.size); }
      else if (o.k === 'end') { window.api.fileEnd({ id: o.id }); }
    } else {
      const f = FileChunker.parseFrame(m.data);
      window.api.fileChunk({ id: f.id, buf: f.bytes });
    }
  }

  function attach(channel) {
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = LOW;
    channel.onmessage = onMessage;
    activeChannel = channel;
    wireDrop();
    wireMainEvents();
  }

  function wireDrop() {
    if (dropWired) return;
    dropWired = true;
    window.addEventListener('dragover', (e) => { e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!activeChannel || activeChannel.readyState !== 'open') return;
      const files = Array.from(e.dataTransfer.files || []);
      files.forEach((f) => sendFile(activeChannel, f));
    });
  }

  let mainWired = false;
  function wireMainEvents() {
    if (mainWired) return;
    mainWired = true;
    window.api.onFileProgress((p) => updateRow('r' + p.id, p.received, p.size));
    window.api.onFileDone((p) => doneRow('r' + p.id, 'Đã nhận xong', true));
  }

  // ---- UI panel ----
  function panel() {
    let el = document.getElementById('filePanel');
    if (!el) {
      el = document.createElement('div');
      el.id = 'filePanel';
      document.body.appendChild(el);
    }
    return el;
  }
  function row(id) { return document.getElementById('ft-' + id); }
  function addRow(id, label, size) {
    const p = panel();
    let r = row(id);
    if (!r) { r = document.createElement('div'); r.id = 'ft-' + id; r.className = 'ft-row'; p.appendChild(r); }
    r.innerHTML = `<span class="ft-label"></span><progress max="100" value="0"></progress>`;
    r.querySelector('.ft-label').textContent = label;
    p.style.display = 'block';
  }
  function updateRow(id, received, size) {
    const r = row(id); if (!r) return;
    const pr = r.querySelector('progress');
    if (pr && size) pr.value = Math.round((received / size) * 100);
  }
  function doneRow(id, label, openable) {
    const r = row(id); if (!r) return;
    r.querySelector('.ft-label').textContent = label;
    const pr = r.querySelector('progress'); if (pr) pr.value = 100;
    if (openable) {
      const b = document.createElement('button');
      b.textContent = 'Mở thư mục';
      b.onclick = () => window.api.openReceivedFolder();
      r.appendChild(b);
    }
    setTimeout(() => { if (row(id)) row(id).remove(); if (!panel().children.length) panel().style.display = 'none'; }, 8000);
  }

  async function sendBytes(name, u8) {
    const ch = activeChannel;
    if (!ch || ch.readyState !== 'open') return;
    const id = nextId++;
    const size = u8.length;
    ch.send(JSON.stringify({ k: 'begin', id, name, size }));
    addRow(id, `Đang gửi ${name}`, size);
    let seq = 0;
    for (let off = 0; off < size; off += CHUNK) {
      const isLast = off + CHUNK >= size;
      await waitDrain(ch);
      ch.send(FileChunker.frameChunk(id, seq++, isLast, u8.subarray(off, off + CHUNK)));
      updateRow(id, Math.min(off + CHUNK, size), size);
    }
    ch.send(JSON.stringify({ k: 'end', id }));
    doneRow(id, `Đã gửi ${name}`);
  }

  global.FileTransfer = { attach, sendFile, sendBytes };
})(window);
