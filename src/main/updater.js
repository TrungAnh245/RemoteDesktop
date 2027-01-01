'use strict';

// Self-update over GitHub Releases. Pure parse/compare lives in
// ../shared/update-check; this module does the IO: fetch the latest release,
// download app.asar, verify its SHA256 against manifest.json, stage it as
// app.asar.pending, then spawn a detached PowerShell helper that waits for the
// app to exit, swaps the file, and relaunches. Only meaningful in a packaged
// build (process.resourcesPath holds the real app.asar).

const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app } = require('electron');
const { summarizeRelease, isNewer, shaMatches } = require('../shared/update-check');

const REPO = 'TrungAnh245/RemoteDesktop';
const UA = 'RemoteDesktop-Updater'; // generic UA — never the user's identity
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;

// GET a URL, following redirects, returning the full body as a string.
function httpsGet(url, depth) {
  return new Promise((resolve, reject) => {
    if ((depth || 0) > 5) return reject(new Error('quá nhiều redirect'));
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' } }, (res) => {
      const loc = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && loc) {
        res.resume();
        return resolve(httpsGet(loc, (depth || 0) + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} khi tải ${url}`));
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('hết thời gian kết nối GitHub')));
  });
}

// GET a URL to a file, following redirects; resolves with the file's hex SHA256.
function httpsDownload(url, destPath, onProgress, depth) {
  return new Promise((resolve, reject) => {
    if ((depth || 0) > 5) return reject(new Error('quá nhiều redirect'));
    const req = https.get(url, { headers: { 'User-Agent': UA } }, (res) => {
      const loc = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && loc) {
        res.resume();
        return resolve(httpsDownload(loc, destPath, onProgress, (depth || 0) + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} khi tải file`));
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let got = 0;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        got += chunk.length;
        hash.update(chunk);
        if (onProgress && total) onProgress(got, total);
      });
      res.on('error', reject);
      out.on('error', reject);
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(hash.digest('hex'))));
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('hết thời gian tải file')));
  });
}

// Returns { available, current, latest?, version?, asarUrl?, manifestUrl?, notes? }.
async function checkForUpdate() {
  if (!app.isPackaged) return { available: false, reason: 'dev' };
  const body = await httpsGet(API_LATEST);
  const release = JSON.parse(body);
  const s = summarizeRelease(release);
  const current = app.getVersion();
  if (!s) return { available: false, current };
  if (!isNewer(current, s.version)) return { available: false, current, latest: s.version };
  return { available: true, current, latest: s.version, ...s };
}

function asarPath() { return path.join(process.resourcesPath, 'app.asar'); }
function pendingPath() { return path.join(process.resourcesPath, 'app.asar.pending'); }

// True if a downloaded-but-not-applied update is waiting (valid asar header).
function hasPendingUpdate() {
  try {
    const p = pendingPath();
    if (!fs.existsSync(p)) return false;
    const head = fs.readFileSync(p).slice(0, 8);
    return head.length === 8 && head[0] !== 0x3c; // not an HTML/JSON error page
  } catch (_) { return false; }
}

// PowerShell helper: wait for THIS app (by pid) + any "Remote Desktop" straggler
// to exit, then retry Move-Item until the asar is free (it's memory-mapped while
// running, released a moment after exit), log the outcome, and relaunch elevated.
function buildSwapScript(pending, asar, exePath, waitPid) {
  const log = '$env:TEMP + "\\rd-update-log.txt"';
  return [
    '$ErrorActionPreference = "SilentlyContinue"',
    `$log = ${log}`,
    'function L($m){ Add-Content -LiteralPath $log -Value ((Get-Date).ToString("HH:mm:ss") + " " + $m) }',
    `L "swap start pid=${waitPid}"`,
    // chờ đúng tiến trình cũ thoát
    `try { Wait-Process -Id ${waitPid} -Timeout 45 } catch {}`,
    // chờ nốt mọi tiến trình "Remote Desktop" còn giữ file (renderer/gpu)
    '$d = (Get-Date).AddSeconds(20)',
    'while ((Get-Process -Name "Remote Desktop") -and (Get-Date) -lt $d) { Start-Sleep -Milliseconds 300 }',
    'Start-Sleep -Milliseconds 800',
    // thử Move nhiều lần đến khi được (file vừa được giải phóng khỏi memory-map)
    '$ok = $false',
    'for ($i=0; $i -lt 60 -and -not $ok; $i++) {',
    `  try { Move-Item -Force -LiteralPath '${pending}' -Destination '${asar}' -ErrorAction Stop; $ok = $true }`,
    '  catch { Start-Sleep -Milliseconds 500 }',
    '}',
    'L ("swap ok=" + $ok)',
    // mở lại (elevated để giữ bơm SYSTEM). Helper vốn đã elevated -> không hỏi UAC.
    `Start-Process -FilePath '${exePath}' -Verb RunAs`,
    'L "relaunched"',
  ].join('\r\n');
}

// Viết script ra đĩa và chạy TÁCH HẲN qua `cmd start` để nó sống sót khi app thoát.
function spawnSwap(pending, waitPid) {
  const scriptPath = path.join(os.tmpdir(), `rd-swap-${Date.now()}.ps1`);
  fs.writeFileSync(scriptPath, buildSwapScript(pending, asarPath(), process.execPath, waitPid), 'utf8');
  const child = spawn('cmd.exe',
    ['/c', 'start', '', '/min', 'powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden', '-File', scriptPath],
    { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return scriptPath;
}

// Download + verify + stage + spawn the detached swap helper. Resolves once the
// helper is launched; the caller must then hard-quit the app so the swap can run.
async function applyUpdate(summary, onProgress) {
  if (!app.isPackaged) throw new Error('Tự cập nhật chỉ chạy trên bản đóng gói.');
  const pending = pendingPath();
  try { if (fs.existsSync(pending)) fs.unlinkSync(pending); } catch (_) {}

  const sha = await httpsDownload(summary.asarUrl, pending, onProgress);

  if (summary.manifestUrl) {
    let manifest = null;
    try { manifest = JSON.parse(await httpsGet(summary.manifestUrl)); } catch (_) {}
    if (manifest && !shaMatches(manifest.asarSha256, sha)) {
      try { fs.unlinkSync(pending); } catch (_) {}
      throw new Error('SHA256 không khớp — huỷ cập nhật để an toàn.');
    }
  }

  // Sanity: a valid asar starts with a little-endian header, never an HTML/JSON
  // error page. Guard against a GitHub error body slipping through.
  const head = fs.readFileSync(pending).slice(0, 8);
  if (head.length < 8 || head[0] === 0x3c /* '<' */) {
    try { fs.unlinkSync(pending); } catch (_) {}
    throw new Error('File tải về không phải asar hợp lệ.');
  }

  spawnSwap(pending, process.pid);
  return { staged: true, sha };
}

// Hoàn tất một bản đã tải dở (app.asar.pending còn đó) — dùng khi lần tráo trước
// không xong. Không tải lại, chỉ dựng helper tráo rồi thoát.
function finishPendingUpdate() {
  if (!hasPendingUpdate()) throw new Error('Không có bản tải dở để hoàn tất.');
  spawnSwap(pendingPath(), process.pid);
  return { staged: true };
}

module.exports = {
  checkForUpdate, applyUpdate, finishPendingUpdate, hasPendingUpdate,
  buildSwapScript, REPO,
};
