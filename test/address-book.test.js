'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const {
  normalizeAddress, addEntry, removeEntry, renameEntry, sortByRecent, MAX_ENTRIES,
} = require('../src/shared/address-book');

test('normalizeAddress trims and lowercases', () => {
  assert.strictEqual(normalizeAddress('  KA24  '), 'ka24');
  assert.strictEqual(normalizeAddress('100.70.129.49'), '100.70.129.49');
});

test('addEntry prepends a new entry with empty name and given timestamp', () => {
  const out = addEntry([], '100.70.129.49', undefined, 1000);
  assert.deepStrictEqual(out, [{ address: '100.70.129.49', name: '', lastUsed: 1000 }]);
});

test('addEntry ignores empty/whitespace address', () => {
  const base = [{ address: 'ka24', name: '', lastUsed: 5 }];
  assert.strictEqual(addEntry(base, '   ', undefined, 9), base);
  assert.strictEqual(addEntry(base, '', undefined, 9), base);
});

test('addEntry dedupes by normalized address, updates time, moves to front', () => {
  const base = [
    { address: 'ka24', name: '', lastUsed: 1 },
    { address: '100.70.129.49', name: '', lastUsed: 2 },
  ];
  const out = addEntry(base, '  KA24 ', undefined, 99);
  assert.strictEqual(out.length, 2); // no duplicate
  assert.strictEqual(out[0].address, 'ka24'); // moved to front
  assert.strictEqual(out[0].lastUsed, 99); // time updated
});

test('addEntry keeps existing name when none given, sets name when given', () => {
  const base = [{ address: 'ka24', name: 'May chu', lastUsed: 1 }];
  const kept = addEntry(base, 'ka24', undefined, 2);
  assert.strictEqual(kept[0].name, 'May chu');
  const named = addEntry(base, 'ka24', 'VMware box', 3);
  assert.strictEqual(named[0].name, 'VMware box');
});

test('addEntry caps at MAX_ENTRIES, dropping the oldest', () => {
  let list = [];
  for (let i = 0; i < MAX_ENTRIES + 5; i++) list = addEntry(list, 'host-' + i, undefined, i);
  assert.strictEqual(list.length, MAX_ENTRIES);
  // most recent (highest i) is kept at front, oldest dropped
  assert.strictEqual(list[0].address, 'host-' + (MAX_ENTRIES + 4));
  assert.ok(!list.some((e) => e.address === 'host-0'));
});

test('removeEntry removes by normalized address', () => {
  const base = [
    { address: 'ka24', name: '', lastUsed: 1 },
    { address: '100.70.129.49', name: '', lastUsed: 2 },
  ];
  const out = removeEntry(base, ' KA24 ');
  assert.deepStrictEqual(out.map((e) => e.address), ['100.70.129.49']);
});

test('renameEntry sets name on matching address, no-op otherwise', () => {
  const base = [{ address: 'ka24', name: '', lastUsed: 1 }];
  assert.strictEqual(renameEntry(base, 'ka24', 'Server')[0].name, 'Server');
  assert.deepStrictEqual(renameEntry(base, 'nope', 'X'), base);
});

test('sortByRecent returns most-recent first without mutating input', () => {
  const base = [
    { address: 'a', name: '', lastUsed: 1 },
    { address: 'b', name: '', lastUsed: 3 },
    { address: 'c', name: '', lastUsed: 2 },
  ];
  const out = sortByRecent(base);
  assert.deepStrictEqual(out.map((e) => e.address), ['b', 'c', 'a']);
  assert.strictEqual(base[0].address, 'a'); // input untouched
});
