'use strict';
// Nạp addon system_inject (token-steal winlogon → CreateProcessAsUser agent ở SYSTEM
// trong session tương tác). Chỉ có trên Windows; nơi khác trả stub.
const path = require('path');

let addon = null;
let loadError = null;
try {
  addon = require('./build/Release/system_inject.node');
} catch (e) {
  loadError = e;
}

// Khi đóng gói, native nằm trong app.asar.unpacked (asar không chạy được exe/.node
// từ trong gói). __dirname có thể trỏ vào app.asar ảo -> đổi sang .unpacked.
const AGENT_EXE = path
  .join(__dirname, 'build', 'Release', 'inject-agent.exe')
  .replace(/\\app\.asar\\/, '\\app.asar.unpacked\\')
  .replace(/\/app\.asar\//, '/app.asar.unpacked/');

// launchAgent(pipeName) -> { ok, pid, error }
// Khởi chạy inject-agent.exe ở mức SYSTEM, truyền tên pipe để agent kết nối lại.
function launchAgent(pipeName, agentExePath) {
  if (!addon) return { ok: false, error: 'addon chưa nạp: ' + (loadError && loadError.message) };
  const exe = agentExePath || AGENT_EXE;
  try {
    return addon.launchAgent(exe, pipeName);
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = { launchAgent, AGENT_EXE, available: !!addon, loadError };
