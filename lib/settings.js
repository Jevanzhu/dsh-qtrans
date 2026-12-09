'use strict';

/**
 * Relay address and what travels. Written by the settings page into
 * ~/.dsh/qtrans/settings.json — the plugin's own directory, which no snapshot
 * group walks.
 */

const fs = require('node:fs');
const path = require('node:path');

const credentials = require('./credentials.js');

/**
 * The config entries a machine keeps to itself unless someone says otherwise.
 *
 * Each answers "what this machine is" rather than "how I use DSH": the model
 * choice follows the credentials a machine holds, the two ui rows record what
 * this install has already shown a person, the session-log switch says whether
 * this machine's conversations may ride the official API, the preset registry is
 * the capability set this machine settled on, and llm-deepseek is a route this
 * machine switched off.
 */
const DEFAULT_EXCLUDES = [
  'agent-default-model',
  'ui-settings-account',
  'ui-settings-general',
  'session-log-deepseek',
  'agent-preset-registry',
  'permission',
  'llm-deepseek',
];

/**
 * The default lists earlier versions shipped, newest first.
 *
 * A saved file that still holds one of these lists was written by that version, so
 * an upgrade knows which entries are new to it and which the person may have
 * dropped on purpose. A list that matches none of them was edited by hand, and
 * adding anything to it would be an opinion the person did not give.
 */
const VERSION_5_DEFAULTS = ['agent-default-model', 'ui-settings-account', 'ui-settings-general', 'agent-preset-registry', 'llm-deepseek'];

const SHIPPED_EXCLUDES = [
  ['agent-default-model', 'ui-settings-account', 'ui-settings-general', 'session-log-deepseek', 'agent-preset-registry', 'llm-deepseek'],
  VERSION_5_DEFAULTS,
  ['agent-default-model', 'ui-settings-account', 'ui-settings-general', 'llm-deepseek'],
];

const DEFAULTS = {
  webdav: { url: '', username: '', prefix: 'qtrans' },
  include: { config: true, plugins: true, instructions: true, skills: true },
  exclude: { config: DEFAULT_EXCLUDES.slice() },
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

/** The ledger key holding the default list a file was last written from. */
const UPGRADED = 'upgraded';

/**
 * The default list this file was last written from, or null when it is the person's.
 *
 * The ledger holds that list itself, so an upgrade adds only what is newer than it
 * and never restores an entry someone dropped. Version 0.3.7 recorded a version tag
 * instead; it is read as the list that version shipped, so an upgrade from it still
 * counts. Without a ledger the saved list has to match a shipped one exactly to be
 * treated as ours.
 */
function previousDefaults(ledger, saved) {
  if (Array.isArray(ledger) && ledger.length > 0) {
    if (typeof ledger[0] === 'string' && ledger[0].indexOf('exclude-defaults@') === 0) {
      return ledger[0] === 'exclude-defaults@5' ? VERSION_5_DEFAULTS : null;
    }
    return ledger;
  }
  return SHIPPED_EXCLUDES.find((list) => list.every((id) => saved.indexOf(id) >= 0)) || null;
}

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
  // A file the page has saved carries its own copy of the defaults, so a default
  // added later has to be added there too — once. The ledger is what keeps a
  // removal from being undone by the next read: an id the person dropped from the
  // list is how they say "this one travels after all", and that has to stick.
  if (plain(next.exclude) && Array.isArray(next.exclude.config)) {
    const saved = next.exclude.config;
    const previous = previousDefaults(next[UPGRADED], saved);
    if (previous) {
      // Only what is newer than the ledger is added: an entry the person dropped
      // stays dropped, which is how they say "this one travels after all". The
      // defaults keep their own order, and anything added by hand follows them.
      const added = DEFAULT_EXCLUDES.filter((id) => previous.indexOf(id) < 0);
      const kept = DEFAULT_EXCLUDES.filter((id) => saved.indexOf(id) >= 0 || added.indexOf(id) >= 0);
      const extras = saved.filter((id) => DEFAULT_EXCLUDES.indexOf(id) < 0);
      next.exclude = Object.assign({}, next.exclude, { config: kept.concat(extras) });
      next[UPGRADED] = DEFAULT_EXCLUDES.slice();
    }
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

module.exports = { DEFAULT_EXCLUDES, DEFAULTS, PRESET_ENTRY, effective, fileOf, merge, migrate, read, redact, write };
