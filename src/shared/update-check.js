'use strict';

// UMD: Node (require) + renderer (<script> -> window.UpdateCheck).
// Pure logic for the self-update feature. No IO here — main fetches from
// GitHub and downloads; this only parses/compares. A GitHub "latest release"
// JSON is the input shape for pickAsset/summarizeRelease.
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.UpdateCheck = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  // "v0.1.2" | "0.1" | "2" -> [major, minor, patch], missing parts = 0.
  function parseVersion(s) {
    const str = String(s == null ? '' : s).trim().replace(/^v/i, '');
    const parts = str.split('.').map((p) => parseInt(p, 10));
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  }

  // True only when `latest` is a valid version strictly greater than `current`.
  function isNewer(current, latest) {
    if (latest == null) return false;
    const raw = String(latest).trim().replace(/^v/i, '');
    // Reject garbage: must look like N(.N(.N)).
    if (!/^\d+(\.\d+){0,2}$/.test(raw)) return false;
    const c = parseVersion(current);
    const l = parseVersion(latest);
    for (let i = 0; i < 3; i++) {
      if (l[i] > c[i]) return true;
      if (l[i] < c[i]) return false;
    }
    return false;
  }

  // browser_download_url of the named asset, or null.
  function pickAsset(release, name) {
    const assets = release && Array.isArray(release.assets) ? release.assets : [];
    const hit = assets.find((a) => a && a.name === name);
    return hit ? hit.browser_download_url : null;
  }

  // { version, asarUrl, manifestUrl, notes } or null if no app.asar asset.
  function summarizeRelease(release) {
    if (!release) return null;
    const asarUrl = pickAsset(release, 'app.asar');
    if (!asarUrl) return null;
    return {
      version: String(release.tag_name || '').trim().replace(/^v/i, ''),
      asarUrl,
      // Agent native (inject-agent.exe): có khi bản phát hành đổi agent. Null nếu
      // không đính kèm -> updater chỉ tráo app.asar (tương thích bản cũ).
      agentUrl: pickAsset(release, 'inject-agent.exe'),
      manifestUrl: pickAsset(release, 'manifest.json'),
      notes: release.body || '',
    };
  }

  // Accept when no expected hash (no manifest). Otherwise case-insensitive equal.
  function shaMatches(expected, actual) {
    if (!expected) return true;
    return String(expected).toLowerCase() === String(actual || '').toLowerCase();
  }

  exports.shaMatches = shaMatches;
  exports.parseVersion = parseVersion;
  exports.isNewer = isNewer;
  exports.pickAsset = pickAsset;
  exports.summarizeRelease = summarizeRelease;
});
