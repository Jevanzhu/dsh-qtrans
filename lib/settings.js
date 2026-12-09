'use strict';

/**
 * Relay address and what travels. Written by the settings page into
 * ~/.dsh/qtrans/settings.json — the plugin's own directory, which no snapshot
 * group walks.
 */

const fs = require('node:fs');
const path = require('node:path');

const credentials = require('./credentials.js');

const DEFAULTS = {
  webdav: { url: '', username: '', prefix: 'qtrans' },
  include: { config: true, plugins: true, instructions: true, skills: true },
  // Facts this machine keeps to itself, by kind. Each entry here answers "what
  // this machine has" rather than "how I use DSH": the model choice follows the
  // credentials a machine holds, the two ui rows record what this install has
  // already shown a person, and llm-deepseek is a route this machine switched off
  // — none of them mean anything anywhere else. The page can put anything else on
  // the list, and take these off it.
  exclude: { config: ['agent-default-model', 'ui-settings-account', 'ui-settings-general', 'llm-deepseek'] },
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

/** The preset registry's entry id, the subject the retired `presets` switch named. */
const PRESET_ENTRY = 'agent-preset-registry';

/**
 * One settings document, read as this version understands it.
 *
 * Two generations of the file outlive the code that wrote them. `include.presets`
 * named a group this version no longer has, and `scope` kept a second copy of the
 * group switches under names nothing here asks for; `installAfterPull` went when a
 * pull began applying what it read. Leaving them is not harmless: a `presets: false`
 * nobody honours is a promise the page cannot keep, and a stale `scope` invites the
 * next reader to treat it as live.
 *
 * The one retired switch with a live successor is `presets` — the preset registry is
 * a config entry now, so "do not share it" migrates into `exclude.config`. Anything
 * but an explicit `false` means "share it", which is what the new default says, so
 * only `false` adds the id. A key this function does not recognise is left alone:
 * guessing at a shape we never shipped is worse than carrying it.
 */
function migrate(value) {
  if (!plain(value)) return value;
  const next = Object.assign({}, value);
  const include = plain(next.include) ? Object.assign({}, next.include) : null;
  const scope = plain(next.scope) ? next.scope : null;
  let seen = false;
  let follow = true;
  if (include && Object.hasOwn(include, 'presets')) {
    seen = true;
    follow = include.presets !== false;
    delete include.presets;
    next.include = include;
  }
  if (scope && Object.hasOwn(scope, 'presets')) {
    seen = true;
    follow = follow && scope.presets !== false;
  }
  // `scope` also carried profile and instruction switches; both groups are read by
  // path now, so the object has no reader left.
  delete next.scope;
  delete next.installAfterPull;
  if (seen && !follow) {
    const exclude = plain(next.exclude) ? Object.assign({}, next.exclude) : {};
    const listed = Array.isArray(exclude.config) ? exclude.config.slice() : [];
    if (listed.indexOf(PRESET_ENTRY) < 0) listed.push(PRESET_ENTRY);
    exclude.config = listed;
    next.exclude = exclude;
  }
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

module.exports = { DEFAULTS, PRESET_ENTRY, effective, fileOf, merge, migrate, read, redact, write };
