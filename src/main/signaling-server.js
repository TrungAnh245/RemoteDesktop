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
    // KHÔNG gán client ở đây: nếu một ws nối sau rồi im lặng, nó sẽ chiếm kênh trả
    // lời và answer đi nhầm socket. client chỉ gán theo ws vừa gửi message (bên dưới),
    // vì reply (answer/candidate) luôn đến SAU khi nhận offer/candidate.
    ws.on('message', (raw) => {
      // QUAN TRỌNG: định tuyến reply (answer/candidate) về ws ĐANG ĐÀM PHÁN — tức
      // ws vừa gửi message — chứ không phải ws kết nối sau cùng. Viewer có thể bấm
      // Kết nối nhiều lần / còn ws cũ; nếu một ws nối sau rồi im lặng mà chiếm
      // 'client' thì answer đi nhầm socket, viewer thật kẹt ở 'checking' (không bao
      // giờ nhận answer). Gán client theo ws gửi offer/candidate để luôn trả đúng chỗ.
      client = ws;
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
