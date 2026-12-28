'use strict';

// Viewer side signaling over WebSocket. Works in both the renderer (browser
// WebSocket) and Node (ws) — uses global WebSocket if present, else require('ws').
//
// connectSignaling(ip, port, { WebSocketImpl, timeoutMs }) -> Promise<handle>
//   handle: { sendOffer(sdp), sendCandidate(c), onAnswer(cb), onCandidate(cb),
//             onError(cb), close() }
// Rejects if it cannot connect within timeoutMs (default 5000).
function connectSignaling(ip, port, opts = {}) {
  const WS =
    opts.WebSocketImpl ||
    (typeof WebSocket !== 'undefined' ? WebSocket : require('ws').WebSocket);
  const timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : 5000;

  return new Promise((resolve, reject) => {
    const ws = new WS(`ws://${ip}:${port}`);
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch {}
      reject(new Error(`Không kết nối được tới ${ip}:${port} trong ${timeoutMs}ms`));
    }, timeoutMs);

    const handlers = { answer: null, candidate: null, error: null };

    const onOpen = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        sendOffer: (sdp) => ws.send(JSON.stringify({ kind: 'offer', data: sdp })),
        sendCandidate: (c) => ws.send(JSON.stringify({ kind: 'candidate', data: c })),
        onAnswer: (cb) => { handlers.answer = cb; },
        onCandidate: (cb) => { handlers.candidate = cb; },
        onError: (cb) => { handlers.error = cb; },
        close: () => ws.close(),
      });
    };

    const onMessage = (ev) => {
      const raw = ev.data != null ? ev.data : ev; // browser event vs ws arg
      let msg;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString());
      } catch {
        return;
      }
      if (msg.kind === 'answer' && handlers.answer) handlers.answer(msg.data);
      else if (msg.kind === 'candidate' && handlers.candidate) handlers.candidate(msg.data);
    };

    const onErr = (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('Lỗi kết nối signaling'));
        return;
      }
      if (handlers.error) handlers.error(err);
    };

    // Hỗ trợ cả API trình duyệt (addEventListener) lẫn ws (on).
    if (ws.addEventListener) {
      ws.addEventListener('open', onOpen);
      ws.addEventListener('message', onMessage);
      ws.addEventListener('error', onErr);
    } else {
      ws.on('open', onOpen);
      ws.on('message', (data) => onMessage({ data }));
      ws.on('error', onErr);
    }
  });
}

module.exports = { connectSignaling };
