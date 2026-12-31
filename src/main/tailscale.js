'use strict';

const os = require('os');

// Dải CGNAT Tailscale dùng: 100.64.0.0/10  (octet 2 trong [64, 127]).
function isTailscaleAddr(a) {
  if (!a || a.family !== 'IPv4' || a.internal) return false;
  const parts = a.address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

/**
 * Tìm địa chỉ IPv4 Tailscale (100.64.0.0/10) đầu tiên.
 * @param {object} [interfaces] map giao diện kiểu os.networkInterfaces(); mặc định lấy thật.
 * @returns {string|null}
 */
function findTailscaleIp(interfaces) {
  const ifaces = interfaces || os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const addr of ifaces[name] || []) {
      if (isTailscaleAddr(addr)) return addr.address;
    }
  }
  return null;
}

/**
 * Liệt kê MỌI địa chỉ IPv4 có thể dùng để kết nối tới máy này (host mở trên mọi
 * interface). Tailscale đứng trước (ưu tiên), rồi LAN. Bỏ loopback/internal,
 * link-local 169.254/16 (không định tuyến được) và IPv6.
 * @param {object} [interfaces]
 * @returns {{address:string, kind:'tailscale'|'lan'}[]}
 */
function listConnectableIps(interfaces) {
  const ifaces = interfaces || os.networkInterfaces();
  const ts = [];
  const lan = [];
  for (const name of Object.keys(ifaces)) {
    for (const addr of ifaces[name] || []) {
      if (!addr || addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // link-local
      if (isTailscaleAddr(addr)) ts.push({ address: addr.address, kind: 'tailscale' });
      else lan.push({ address: addr.address, kind: 'lan' });
    }
  }
  return ts.concat(lan);
}

module.exports = { findTailscaleIp, listConnectableIps };
