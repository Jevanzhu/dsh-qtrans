'use strict';

/**
 * The snapshot: a set of facts, one per owner, with no profile dimension.
 *
 * Facts are keyed by what owns them — a config entry id, a package name, a path
 * — not by the profile that produced them, so one machine's desktop profile can
 * be applied to another machine's web profile. Each fact is filled in by the
 * target machine itself; nothing here is a file to paste.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const files = require('./files.js');
const homeLib = require('./home.js');
const scope = require('./scope.js');

const FORMAT = 'dsh-qtrans/state@1';

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

/** The installed DSH version, when this process can see it. */
function dshVersion() {
  const declared = String(process.env.DSH_VERSION || '').trim();
  if (declared) return declared;
  const install = String(process.env.DSH_INSTALL_DIR || '').trim();
  if (!install) return null;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(install, 'package.json'), 'utf8'));
    return manifest && manifest.version ? String(manifest.version) : null;
  } catch {
    return null;
  }
}

/** What the user set on each entry, not what a bundle layer gave it. */
function configFacts(ctx, facts, skipped, exclude, entries) {
  const editor = homeLib.service(ctx, 'configEditor');
  if (!editor || typeof editor.configuration !== 'function') {
    skipped.push('配置：当前 DSH 没有 configEditor 服务');
    return;
  }
  for (const item of editor.configuration()) {
    const options = (item && item.entry && item.entry.options) || {};
    if (!options.id) continue;
    const id = String(options.id);
    const name = String(options.name || '');
    const config = item && item.override;
    if (!config || typeof config !== 'object' || Array.isArray(config)) continue;
    if (Object.keys(config).length === 0) continue;
    // A third-party bundle's settings are not facts about DSH: they answer how that
    // plugin is set up on this machine, and the target may not have the plugin at
    // all. Reported once so "did not travel" never reads as "disappeared".
    if (scope.isExternalEntry(name)) {
      skipped.push(name + '：第三方插件的设置暂不同步');
      continue;
    }
    // Listed before the exclusion test: an entry kept at home is exactly what the
    // page has to show as switchable, and it is listed only when it carries an
    // override — the list is what this machine shares, not every entry DSH knows.
    entries.push({ id, name });
    if (scope.stayedHome(exclude, 'config:' + id)) continue;
    facts['config:' + id] = { name, config: clone(config) };
  }
}

/** Installed plugins, with the exact spec the profile records for each. */
async function pluginFacts(ctx, facts, skipped) {
  const manager = homeLib.service(ctx, 'pluginManager');
  if (!manager || typeof manager.listBundles !== 'function') {
    skipped.push('插件：当前 DSH 没有 pluginManager 服务');
    return;
  }
  const rows = await manager.listBundles();
  for (const row of rows) {
    if (!row || !row.installed || !row.source) continue;
    const value = { spec: String(row.source), enabled: Boolean(row.enabled) };
    // A path on this disk is not a fact another machine can act on. Reporting it
    // once is the difference between "did not travel" and "disappeared".
    if (scope.isLocalSpec(value)) {
      skipped.push(row.name + ' 是本机路径（' + value.spec + '），别的机器装不了，没有进快照');
      continue;
    }
    facts['plugin:' + row.name] = value;
  }
}

/**
 * Read this machine's facts.
 * @param ctx Host plugin context.
 * @param where Result of home.contextOf.
 * @param include Group switches.
 * @returns The snapshot document.
 */
async function capture(ctx, where, include, exclude) {
  const facts = {};
  const entries = [];
  const skipped = [];
  if (scope.enabled(include, 'config')) configFacts(ctx, facts, skipped, exclude, entries);
  if (scope.enabled(include, 'plugin')) await pluginFacts(ctx, facts, skipped);
  Object.assign(facts, files.capture(where.home, include, skipped));
  return {
    format: FORMAT,
    createdAt: new Date().toISOString(),
    machine: os.hostname(),
    platform: process.platform,
    dsh: dshVersion(),
    originProfile: where.profile.name,
    facts,
    entries,
    skipped,
  };
}

/**
 * Older snapshots and baselines keyed a file fact by its kind and path:
 * `instruction:AGENTS.md`, `skill:skills/demo/SKILL.md`. The key is now the path
 * the target machine writes, so every document is read through here — the relay's
 * copy, the baseline, an archive — and only the path survives.
 */
function migrate(facts) {
  const out = {};
  for (const key of Object.keys(facts || {})) {
    const text = String(key);
    let next = text;
    // Only a key that spells a real path is rewritten. A malformed one — a path
    // that escapes the home, a name that is not an instruction file — keeps its
    // old spelling, so the same guards reject it as before.
    if (text.indexOf('instruction:') === 0) {
      const name = text.slice('instruction:'.length);
      if (scope.INSTRUCTIONS.has(name)) next = name;
    } else if (text.indexOf('skill:') === 0) {
      const rel = text.slice('skill:'.length);
      if (rel.indexOf(scope.SKILL_DIR + '/') === 0) next = rel;
    }
    out[next] = facts[key];
  }
  return out;
}

function parse(value) {
  const doc = typeof value === 'string' ? JSON.parse(value) : value;
  if (!doc || typeof doc !== 'object') throw new Error('快照不是一个对象');
  if (doc.format !== FORMAT) throw new Error('快照格式不认识: ' + String(doc.format || '(空)'));
  if (!doc.facts || typeof doc.facts !== 'object' || Array.isArray(doc.facts)) throw new Error('快照缺少 facts');
  doc.facts = migrate(doc.facts);
  return doc;
}

function basePath(stateDir) {
  return path.join(stateDir, 'base.json');
}

/** Last synced facts, plus the keys this machine cannot represent. */
function readBase(stateDir) {
  try {
    const value = JSON.parse(fs.readFileSync(basePath(stateDir), 'utf8'));
    if (!value || typeof value !== 'object' || !value.facts) return null;
    value.facts = migrate(value.facts);
    value.declined = migrate(value.declined || {});
    return value;
  } catch {
    return null;
  }
}

function writeBase(stateDir, doc, declined) {
  fs.mkdirSync(stateDir, { recursive: true });
  const value = {
    savedAt: new Date().toISOString(),
    createdAt: doc.createdAt || null,
    facts: doc.facts,
    declined: declined || {},
  };
  fs.writeFileSync(basePath(stateDir), JSON.stringify(value) + '\n');
  return value;
}

function count(facts) {
  return Object.keys(facts || {}).length;
}

module.exports = { FORMAT, basePath, capture, clone, count, dshVersion, migrate, parse, readBase, writeBase };
