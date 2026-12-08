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

function fileOf(stateDir) {
  return path.join(stateDir, 'settings.json');
}

function read(stateDir) {
  try {
    const value = JSON.parse(fs.readFileSync(fileOf(stateDir), 'utf8'));
    return plain(value) ? value : {};
  } catch {
    return {};
  }
}

function write(stateDir, patch) {
  const next = merge(read(stateDir), patch || {});
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(fileOf(stateDir), JSON.stringify(next, null, 2) + '\n');
  return next;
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
  const merged = merge(merge(DEFAULTS, plain(config) ? config : {}), read(stateDir));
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

module.exports = { DEFAULTS, effective, fileOf, merge, read, redact, write };
