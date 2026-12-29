'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { receivedPath } = require('../shared/file-chunker');

const streams = new Map(); // id -> { ws, path, size, received }

function dir() {
  const d = path.join(app.getPath('downloads'), 'RemoteDesktop-Received');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function sanitize(name) {
  return (
    String(name).replace(/[\\/:*?"<>|\r\n]/g, '_').replace(/^\.+/, '').slice(0, 200) || 'file'
  );
}

function begin(id, name, size) {
  const p = receivedPath(dir(), sanitize(name), fs.existsSync);
  const ws = fs.createWriteStream(p);
  streams.set(id, { ws, path: p, size: Number(size) || 0, received: 0 });
}

function chunk(id, buf) {
  const s = streams.get(id);
  if (!s) return null;
  const b = Buffer.from(buf);
  s.ws.write(b);
  s.received += b.length;
  return { received: s.received, size: s.size, path: s.path };
}

function end(id) {
  const s = streams.get(id);
  if (!s) return null;
  s.ws.end();
  streams.delete(id);
  return s.path;
}

module.exports = { begin, chunk, end, dir };
