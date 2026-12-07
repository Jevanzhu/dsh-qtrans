'use strict';

/**
 * Relay address and what travels. Written by the settings page into
 * ~/.dsh-qtrans/settings.json — outside the DSH home, so it never syncs itself.
 */

const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  webdav: { url: '', username: '', passwordEnv: '', prefix: 'qtrans' },
  include: { config: true, plugins: true, instructions: true, presets: true, skills: true },
};

function plain(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Later values win; missing keys keep the earlier ones. */
function merge(base, extra) {
  if (!plain(base)) return plain(extra) ? merge({}, extra) : extra;
  if (!plain(extra)) return extra === undefined ? base : extra;
  const out = {};
  for (const key of Object.keys(base)) out[key] = base[key];
  for (const key of Object.keys(extra)) out[key] = plain(out[key]) ? merge(out[key], extra[key]) : extra[key];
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

/** Saved values win over the row config; the page is the one place to edit them. */
function effective(config, stateDir) {
  return merge(merge(DEFAULTS, plain(config) ? config : {}), read(stateDir));
}

module.exports = { DEFAULTS, effective, fileOf, merge, read, write };
