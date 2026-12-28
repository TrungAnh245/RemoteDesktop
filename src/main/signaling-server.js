'use strict';

const { WebSocketServer } = require('ws');

// Host side: WebSocket server bound to a single address (the Tailscale IP).
// Relays signaling envelopes {kind:'offer'|'answer'|'candidate', data} between
// the host and the one connected viewer.
//
// startSignalingServer(ip, port, { onMessage }) -> { send(msg), close() }
function startSignalingServer(ip, port, { onMessage } = {}) {
  const wss = new WebSocketServer({ host: ip, port });
  let client = null;

  // Promise giải quyết khi server đã lắng nghe, trả về cổng thực tế.
  const ready = new Promise((resolve) => {
    wss.on('listening', () => resolve(wss.address().port));
  });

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
