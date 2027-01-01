'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const {
  parseVersion, isNewer, pickAsset, summarizeRelease, shaMatches,
} = require('../src/shared/update-check');

test('shaMatches is case-insensitive and skips when no expected', () => {
  assert.equal(shaMatches('ABCdef', 'abcdef'), true);
  assert.equal(shaMatches('abcdef', 'abcdef'), true);
  assert.equal(shaMatches('abcdef', 'ffffff'), false);
  assert.equal(shaMatches('', 'abcdef'), true);   // no manifest hash -> accept
  assert.equal(shaMatches(null, 'abcdef'), true); // no manifest hash -> accept
  assert.equal(shaMatches('abcdef', ''), false);  // expected but got nothing
});

test('parseVersion strips v and splits into numbers', () => {
  assert.deepEqual(parseVersion('v0.1.2'), [0, 1, 2]);
  assert.deepEqual(parseVersion('0.1.2'), [0, 1, 2]);
  assert.deepEqual(parseVersion('1.0'), [1, 0, 0]);
  assert.deepEqual(parseVersion('2'), [2, 0, 0]);
});

test('isNewer compares semver numerically', () => {
  assert.equal(isNewer('0.1.0', '0.1.1'), true);
  assert.equal(isNewer('0.1.0', 'v0.1.1'), true);
  assert.equal(isNewer('0.1.0', '0.2.0'), true);
  assert.equal(isNewer('0.1.0', '1.0.0'), true);
  assert.equal(isNewer('0.1.2', '0.1.10'), true); // numeric, not lexical
  assert.equal(isNewer('0.1.1', '0.1.1'), false); // same
  assert.equal(isNewer('0.2.0', '0.1.9'), false); // older
});

test('isNewer is false for garbage latest', () => {
  assert.equal(isNewer('0.1.0', ''), false);
  assert.equal(isNewer('0.1.0', null), false);
  assert.equal(isNewer('0.1.0', 'not-a-version'), false);
});

test('pickAsset finds an asset download url by name', () => {
  const release = {
    assets: [
      { name: 'manifest.json', browser_download_url: 'https://x/manifest.json' },
      { name: 'app.asar', browser_download_url: 'https://x/app.asar' },
    ],
  };
  assert.equal(pickAsset(release, 'app.asar'), 'https://x/app.asar');
  assert.equal(pickAsset(release, 'manifest.json'), 'https://x/manifest.json');
  assert.equal(pickAsset(release, 'missing.bin'), null);
  assert.equal(pickAsset({}, 'app.asar'), null);
  assert.equal(pickAsset(null, 'app.asar'), null);
});

test('summarizeRelease extracts version, asar url, notes', () => {
  const release = {
    tag_name: 'v0.1.3',
    body: 'Sửa scroll',
    assets: [
      { name: 'app.asar', browser_download_url: 'https://x/app.asar' },
      { name: 'manifest.json', browser_download_url: 'https://x/manifest.json' },
    ],
  };
  const s = summarizeRelease(release);
  assert.equal(s.version, '0.1.3');
  assert.equal(s.asarUrl, 'https://x/app.asar');
  assert.equal(s.manifestUrl, 'https://x/manifest.json');
  assert.equal(s.notes, 'Sửa scroll');
});

test('summarizeRelease extracts agent url when present', () => {
  const release = {
    tag_name: 'v0.1.5',
    assets: [
      { name: 'app.asar', browser_download_url: 'https://x/app.asar' },
      { name: 'inject-agent.exe', browser_download_url: 'https://x/inject-agent.exe' },
    ],
  };
  const s = summarizeRelease(release);
  assert.equal(s.agentUrl, 'https://x/inject-agent.exe');
});

test('summarizeRelease agentUrl is null when no agent asset', () => {
  const release = {
    tag_name: 'v0.1.4',
    assets: [{ name: 'app.asar', browser_download_url: 'https://x/app.asar' }],
  };
  assert.equal(summarizeRelease(release).agentUrl, null);
});

test('summarizeRelease returns null when no asar asset', () => {
  assert.equal(summarizeRelease({ tag_name: 'v0.1.3', assets: [] }), null);
  assert.equal(summarizeRelease(null), null);
});
