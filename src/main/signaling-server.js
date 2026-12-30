'use strict';

const { WebSocketServer } = require('ws');

// Host side: WebSocket server bound to a single address (the Tailscale IP).
// Relays signaling envelopes {kind:'offer'|'answer'|'candidate', data} between
// the host and the one connected viewer.
//
// startSignalingServer(ip, port, { onMessage }) -> { send(msg), close() }
function startSignalingServer(ip, port, { onMessage, onError } = {}) {
  const wss = new WebSocketServer({ host: ip, port });
  let client = null;

  // Handler 'error' thường trực: WebSocketServer là EventEmitter, 'error' không
  // ai nghe sẽ bị ném lại -> sập tiến trình main. Route về onError thay vì sập.
  wss.on('error', (err) => {
    if (onError) onError(err);
  });

  // Promise: resolve khi đã lắng nghe (trả cổng), reject nếu bind lỗi.
  const ready = new Promise((resolve, reject) => {
    wss.on('listening', () => resolve(wss.address().port));
    wss.on('error', (err) => reject(err));
  });
  // Nuốt lỗi "unhandled rejection" nếu không ai await ready.
  ready.catch(() => {});

  wss.on('connection', (ws) => {
    client = ws;
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return; // bỏ qua gói hỏng
      }
      if (onMessage) onMessage(msg);
    });
    // BẮT BUỘC: ws là EventEmitter; khi viewer đóng đột ngột (nút X / kill tiến
    // trình, TCP reset) hoặc gửi frame hỏng, socket phía host phát 'error'. Không
    // nghe -> EventEmitter ném -> SẬP main host -> hết chia sẻ -> không kết nối lại
    // được. Nuốt im lặng (lỗi ngắt kết nối là bình thường, không phải lỗi bind để
    // báo user); 'close' sẽ dọn dẹp client sau đó.
    ws.on('error', () => { /* ngắt kết nối bình thường — bỏ qua */ });
    ws.on('close', () => {
      if (client === ws) client = null;
    });
  });

  return {
    send(msg) {
      if (client && client.readyState === client.OPEN) {
        client.send(JSON.stringify(msg));
      }
    },
    close() {
      wss.close();
      if (client) client.close();
    },
    ready,
    // cổng thực tế đang nghe (có giá trị sau khi `ready` giải quyết)
    get port() {
      return wss.address() && wss.address().port;
    },
  };
}

module.exports = { startSignalingServer };
