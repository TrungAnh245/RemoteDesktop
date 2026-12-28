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

function waitFor(cond, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (cond()) { clearInterval(iv); resolve(); }
      else if (Date.now() - t0 > timeoutMs) { clearInterval(iv); reject(new Error('waitFor timeout')); }
    }, 10);
  });
}
