'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { WebSocket } = require('ws');
const { startSignalingServer } = require('../src/main/signaling-server');
const { connectSignaling } = require('../src/renderer/signaling-client');

const HOST = '127.0.0.1'; // test override của "chỉ bind IP Tailscale"

test('offer/answer/candidate round-trip giữa viewer và host', async () => {
  const received = { offer: null, candidate: null };
  const server = startSignalingServer(HOST, 0, {
    onMessage: (msg) => {
      if (msg.kind === 'offer') received.offer = msg.data;
      if (msg.kind === 'candidate') received.candidate = msg.data;
    },
  });
  const port = await server.ready;

  const answers = [];
  const candidates = [];
  const client = await connectSignaling(HOST, port, { WebSocketImpl: WebSocket });
  client.onAnswer((sdp) => answers.push(sdp));
  client.onCandidate((c) => candidates.push(c));

  client.sendOffer('SDP_OFFER');
  client.sendCandidate('CAND_FROM_VIEWER');

  await waitFor(() => received.offer === 'SDP_OFFER' && received.candidate === 'CAND_FROM_VIEWER');

  server.send({ kind: 'answer', data: 'SDP_ANSWER' });
  server.send({ kind: 'candidate', data: 'CAND_FROM_HOST' });

  await waitFor(() => answers.length === 1 && candidates.length === 1);

  assert.equal(received.offer, 'SDP_OFFER');
  assert.equal(received.candidate, 'CAND_FROM_VIEWER');
  assert.equal(answers[0], 'SDP_ANSWER');
  assert.equal(candidates[0], 'CAND_FROM_HOST');

  client.close();
  server.close();
});

test('reject khi không có ai nghe, trong thời hạn', async () => {
  const start = Date.now();
  await assert.rejects(
    connectSignaling(HOST, 59999, { WebSocketImpl: WebSocket, timeoutMs: 1500 })
  );
  assert.ok(Date.now() - start < 3000, 'phải thất bại nhanh, không treo');
});

test('bind trùng cổng -> ready reject và onError được gọi, không ném', async () => {
  const s1 = startSignalingServer(HOST, 0, {});
  const port = await s1.ready;
  let errored = false;
  const s2 = startSignalingServer(HOST, port, { onError: () => { errored = true; } });
  await assert.rejects(s2.ready);
  assert.ok(errored, 'onError phải được gọi');
  s1.close();
  s2.close();
});

test('viewer đóng đột ngột (TCP reset) không làm sập host; host vẫn nhận kết nối mới', async () => {
  const seen = [];
  const server = startSignalingServer(HOST, 0, { onMessage: (m) => seen.push(m) });
  const port = await server.ready;

  // Viewer 1 kết nối rồi reset đột ngột (RST) — giống đóng bằng nút X / kill tiến
  // trình. Trên socket phía host sẽ phát 'error' (ECONNRESET); nếu không có handler
  // thì EventEmitter ném -> sập main host.
  const w1 = new WebSocket(`ws://${HOST}:${port}`);
  await once(w1, 'open');
  w1.on('error', () => {});
  // Gửi một frame WebSocket KHÔNG hợp lệ (opcode dành riêng 0x3) thẳng lên socket.
  // ws server sẽ phát sự kiện 'error' trên socket phía host; nếu không có handler
  // thì EventEmitter ném -> sập tiến trình main của host (đúng triệu chứng: đóng
  // viewer đột ngột rồi không kết nối lại được).
  w1._socket.write(Buffer.from([0x83, 0x00]));

  await delay(150); // để host xử lý sự kiện error

  // Host phải còn sống: viewer 2 kết nối và gửi offer tới nơi.
  const w2 = new WebSocket(`ws://${HOST}:${port}`);
  await once(w2, 'open');
  w2.on('error', () => {});
  w2.send(JSON.stringify({ kind: 'offer', data: 'SDP2' }));
  await waitFor(() => seen.some((m) => m.kind === 'offer' && m.data === 'SDP2'));

  assert.ok(seen.some((m) => m.kind === 'offer' && m.data === 'SDP2'), 'host nhận offer của viewer mới sau reset');

  w2.close();
  server.close();
});

test('answer đi tới ws đang đàm phán (đã gửi offer), không phải ws kết nối sau rồi im lặng', async () => {
  const seen = [];
  const server = startSignalingServer(HOST, 0, { onMessage: (m) => seen.push(m) });
  const port = await server.ready;

  // Viewer A kết nối và GỬI offer (đang đàm phán thật).
  const a = new WebSocket(`ws://${HOST}:${port}`);
  await once(a, 'open');
  a.on('error', () => {});
  const aMsgs = [];
  a.on('message', (d) => aMsgs.push(d.toString()));
  a.send(JSON.stringify({ kind: 'offer', data: 'OFFER_A' }));
  await waitFor(() => seen.some((m) => m.kind === 'offer' && m.data === 'OFFER_A'));

  // Một ws B kết nối SAU nhưng KHÔNG gửi gì (giống lần bấm Kết nối thừa / ws cũ
  // chiếm chỗ). Trước fix: B thành 'client' -> answer đi nhầm sang B.
  const b = new WebSocket(`ws://${HOST}:${port}`);
  await once(b, 'open');
  b.on('error', () => {});
  const bMsgs = [];
  b.on('message', (d) => bMsgs.push(d.toString()));
  await delay(60);

  // Host trả answer: phải tới A (ws đã gửi offer), không phải B (im lặng).
  server.send({ kind: 'answer', data: 'ANSWER' });
  await waitFor(() => aMsgs.some((m) => m.includes('ANSWER')));

  assert.ok(aMsgs.some((m) => m.includes('ANSWER')), 'A (ws đã gửi offer) phải nhận answer');
  assert.ok(!bMsgs.some((m) => m.includes('ANSWER')), 'B (ws im lặng) KHÔNG được nhận answer');

  a.close();
  b.close();
  server.close();
});

test('candidate của ws cũ (zombie) không cướp kênh trả lời của viewer mới', async () => {
  // Tái hiện lỗi "kết nối lại -> remote=0": viewer cũ A chưa đóng hẳn vẫn trickle
  // candidate; viewer mới B gửi offer. Answer/candidate của host PHẢI về B (ws gửi
  // offer mới nhất), không bị candidate của A làm lệch client sang A.
  const seen = [];
  const server = startSignalingServer(HOST, 0, { onMessage: (m) => seen.push(m) });
  const port = await server.ready;

  const a = new WebSocket(`ws://${HOST}:${port}`);
  await once(a, 'open');
  a.on('error', () => {});
  const aMsgs = [];
  a.on('message', (d) => aMsgs.push(d.toString()));
  a.send(JSON.stringify({ kind: 'offer', data: 'OFFER_A' }));
  await waitFor(() => seen.some((m) => m.data === 'OFFER_A'));

  const b = new WebSocket(`ws://${HOST}:${port}`);
  await once(b, 'open');
  b.on('error', () => {});
  const bMsgs = [];
  b.on('message', (d) => bMsgs.push(d.toString()));
  b.send(JSON.stringify({ kind: 'offer', data: 'OFFER_B' }));
  await waitFor(() => seen.some((m) => m.data === 'OFFER_B'));

  // A (zombie) trickle một candidate SAU offer của B. Không được làm lệch client.
  a.send(JSON.stringify({ kind: 'candidate', data: 'ZOMBIE_CAND' }));
  await waitFor(() => seen.some((m) => m.data === 'ZOMBIE_CAND'));

  server.send({ kind: 'answer', data: 'ANSWER_FOR_B' });
  await waitFor(() => bMsgs.some((m) => m.includes('ANSWER_FOR_B')));

  assert.ok(bMsgs.some((m) => m.includes('ANSWER_FOR_B')), 'B (offer mới nhất) phải nhận answer');
  assert.ok(!aMsgs.some((m) => m.includes('ANSWER_FOR_B')), 'A (zombie) KHÔNG được nhận answer');

  a.close();
  b.close();
  server.close();
});

function once(emitter, event) {
  return new Promise((resolve) => emitter.once(event, resolve));
}
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitFor(cond, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (cond()) { clearInterval(iv); resolve(); }
      else if (Date.now() - t0 > timeoutMs) { clearInterval(iv); reject(new Error('waitFor timeout')); }
    }, 10);
  });
}
