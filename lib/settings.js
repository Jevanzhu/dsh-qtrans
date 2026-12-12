'use strict';

/**
 * Relay address and local behaviour. Written by the settings page into
 * ~/.dsh/qtrans/settings.json — the plugin's own directory, which no snapshot
 * group walks.
 */

const fs = require('node:fs');
const path = require('node:path');

const credentials = require('./credentials.js');

const DEFAULTS = {
  webdav: { url: '', username: '', prefix: 'qtrans' },
  // How many archives the relay keeps: per device-and-profile slot, and in all.
  // Zero turns archiving off, which is a setting rather than a missing feature.
  keep: { perSlot: 5, total: 30 },
  // Auto-save only publishes, so it is off until a person turns it on: a switch
  // that writes to a relay should be an explicit one. The numbers are windows,
  // not features, and they default to the least a background loop can cost;
  // lib/auto.js clamps them again before anything runs.
  auto: {
    enabled: false,
    detectSeconds: 300,
    debounceSeconds: 600,
    intervalMinutes: 1440,
    retrySeconds: 600,
    retryMaxSeconds: 3600,
    timeoutSeconds: 120,
  },
};

/**
 * Keys a JSON body must never be able to write.
 *
 * JSON.parse keeps `__proto__` as an own property, and assigning that name onto a
 * plain object rewrites the object's prototype instead of adding a key — a page
 * posting one would poison every later read of the merged settings.
 */
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

function plain(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Later values win; missing keys keep the earlier ones. */
function merge(base, extra) {
  if (!plain(base)) return plain(extra) ? merge({}, extra) : extra;
  if (!plain(extra)) return extra === undefined ? base : extra;
  const out = {};
  for (const key of Object.keys(base)) if (!UNSAFE.has(key)) out[key] = base[key];
  for (const key of Object.keys(extra)) {
    if (UNSAFE.has(key)) continue;
    out[key] = plain(out[key]) ? merge(out[key], extra[key]) : extra[key];
  }
  return out;
}

/**
 * One settings document, read as this version understands it.
 *
 * Older files carried scope decisions this version no longer has: `include`
 * (group switches and the per-entry travel list), `exclude` (the held list and
 * its `upgraded` ledger), the `scope` duplicate, and `installAfterPull`, which
 * went when a pull began applying what it read. The sync set is fixed now, so
 * every one of those keys is dead weight; a migration drops them instead of
 * carrying a shape nothing reads.
 *
 * A key this function does not recognise is left alone: guessing at a shape we
 * never shipped is worse than carrying it.
 */
function migrate(value) {
  if (!plain(value)) return value;
  const next = Object.assign({}, value);
  delete next.scope;
  delete next.installAfterPull;
  delete next.include;
  delete next.exclude;
  delete next.upgraded;
  return next;
}

function fileOf(stateDir) {
  return path.join(stateDir, 'settings.json');
}

/** Replace the file, rather than merge into it: a migration has to be able to drop a key. */
function persist(stateDir, value) {
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(fileOf(stateDir), JSON.stringify(value, null, 2) + '\n');
  return value;
}

function read(stateDir) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(fileOf(stateDir), 'utf8'));
  } catch {
    return {};
  }
  if (!plain(value)) return {};
  const next = migrate(value);
  // Write the migration back on the way through, once: a file left in the old shape
  // would be re-migrated on every status call and audited as if it still had those keys.
  // A home that refuses the write still answers with the migrated view — reading status
  // is not the moment to fail over a key nobody uses.
  if (JSON.stringify(next) !== JSON.stringify(value)) {
    try {
      persist(stateDir, next);
    } catch {
      /* read-only home: the migration is carried in memory, and the next write persists it */
    }
  }
  return next;
}

function write(stateDir, patch) {
  // A patch from an older page can still carry the retired keys; migrating the merged
  // result keeps them from being written back after `read` cleaned them up.
  return persist(stateDir, migrate(merge(read(stateDir), patch || {})));
}

/**
 * Saved values win over the row config; the page is the one place to edit them.
 *
 * The password is not one of them: it comes from the local credential file, so
 * the value the page typed sits on exactly one machine. A hand-written
 * `passwordEnv` stays honoured as the headless fallback — a profile with no page
 * still has to name where its secret lives.
 */
function effective(config, stateDir) {
  const merged = migrate(merge(merge(DEFAULTS, plain(config) ? config : {}), read(stateDir)));
  const webdav = Object.assign({}, merged.webdav);
  const env = String(webdav.passwordEnv || '').trim();
  const stored = credentials.read(stateDir);
  webdav.password = stored || (env ? String(process.env[env] || '') : '');
  webdav.hasPassword = Boolean(webdav.password);
  return Object.assign({}, merged, { webdav });
}

/** What a route may return: the fact that a password exists, never the password. */
function redact(settings) {
  return Object.assign({}, settings, { webdav: Object.assign({}, settings.webdav, { password: '' }) });
}

module.exports = { DEFAULTS, effective, fileOf, merge, migrate, read, redact, write };
