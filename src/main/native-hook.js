'use strict';

// Facade cho addon native low-level hook (keyboard + mouse, có suppress).
// Nạp ở main process. Nếu addon không build/nạp được -> available:false + no-op,
// app vẫn chạy (suy biến: phím đặc biệt best-effort DOM, tắt khoá host).
//
// loadHook(requireFn) cho phép tiêm loader để test không cần addon thật.

const REQUIRED = ['start', 'stop', 'setSuppressKeys', 'setLockInput'];

function noopHook() {
  return {
    available: false,
    start() {},
    stop() {},
    setSuppressKeys() {},
    setLockInput() {},
  };
}

function loadHook(requireFn) {
  const load = requireFn || ((id) => require(id));
  let addon;
  try {
    addon = load('../../native/lowlevel-hook');
  } catch (e) {
    return noopHook();
  }
  if (!addon || REQUIRED.some((k) => typeof addon[k] !== 'function')) {
    return noopHook();
  }
  return {
    available: true,
    start: (cb) => addon.start(cb),
    stop: () => addon.stop(),
    setSuppressKeys: (b) => addon.setSuppressKeys(!!b),
    setLockInput: (b) => addon.setLockInput(!!b),
  };
}

module.exports = { loadHook };
