'use strict';

// UMD: Node (require) + renderer (<script> -> window.AddressBook).
// Pure logic for the viewer's host-address book / history. No IO here — main
// owns the JSON file; renderer renders. Entry: { address, name, lastUsed }.
(function (global, factory) {
  const exp = {};
  factory(exp);
  if (typeof module !== 'undefined' && module.exports) module.exports = exp;
  else global.AddressBook = exp;
})(typeof self !== 'undefined' ? self : this, function (exports) {
  const MAX_ENTRIES = 20;

  function normalizeAddress(addr) {
    return String(addr == null ? '' : addr).trim().toLowerCase();
  }

  function sortByRecent(entries) {
    return entries.slice().sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
  }

  // Upsert by normalized address: move to front, bump lastUsed, keep old name
  // unless a non-empty name is given. Cap to MAX_ENTRIES (drop oldest).
  function addEntry(entries, address, name, now) {
    const key = normalizeAddress(address);
    if (!key) return entries; // ignore blank
    const ts = typeof now === 'number' ? now : Date.now();
    const prev = entries.find((e) => normalizeAddress(e.address) === key);
    const kept = entries.filter((e) => normalizeAddress(e.address) !== key);
    const entry = {
      address: key,
      name: name ? String(name) : (prev ? prev.name : ''),
      lastUsed: ts,
    };
    return [entry, ...kept].slice(0, MAX_ENTRIES);
  }

  function removeEntry(entries, address) {
    const key = normalizeAddress(address);
    return entries.filter((e) => normalizeAddress(e.address) !== key);
  }

  function renameEntry(entries, address, name) {
    const key = normalizeAddress(address);
    return entries.map((e) =>
      normalizeAddress(e.address) === key ? Object.assign({}, e, { name: String(name) }) : e);
  }

  exports.MAX_ENTRIES = MAX_ENTRIES;
  exports.normalizeAddress = normalizeAddress;
  exports.sortByRecent = sortByRecent;
  exports.addEntry = addEntry;
  exports.removeEntry = removeEntry;
  exports.renameEntry = renameEntry;
});
