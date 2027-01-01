'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { buildSwapScript } = require('../src/main/updater');

test('buildSwapScript moves only the asar when no agent given', () => {
  const s = buildSwapScript('C:\\r\\app.asar.pending', 'C:\\r\\app.asar', 'C:\\app.exe', 1234);
  assert.match(s, /Move-Item[^\r\n]*app\.asar\.pending/);
  // Không có lệnh TRÁO agent khi không truyền đường dẫn agent (vẫn chờ agent thoát).
  assert.ok(!/Move-Item[^\r\n]*inject-agent\.exe\.pending/.test(s), 'no agent move when agent not provided');
});

test('buildSwapScript also moves the agent exe when agent paths given', () => {
  const s = buildSwapScript(
    'C:\\r\\app.asar.pending', 'C:\\r\\app.asar', 'C:\\app.exe', 1234,
    'C:\\r\\unpacked\\inject-agent.exe.pending', 'C:\\r\\unpacked\\inject-agent.exe',
  );
  assert.match(s, /Move-Item[^\r\n]*inject-agent\.exe\.pending/);
  assert.match(s, /inject-agent\.exe'/);
  // Vẫn chờ app thoát và relaunch như cũ.
  assert.match(s, /Wait-Process -Id 1234/);
  assert.match(s, /Start-Process -FilePath 'C:\\app\.exe' -Verb RunAs/);
});
