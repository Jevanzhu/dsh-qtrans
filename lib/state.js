'use strict';

/**
 * The snapshot: the two configuration entries this plugin shares, and the plugin
 * inventory the relay publishes for people to install from.
 *
 * Facts are the values both machines agree on. The plugin inventory is a list,
 * not a fact: installing is a decision a person makes on the machine that will
 * run the plugin, so the relay never installs anything by itself.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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

/** What the user set on the two shared entries, not what a bundle layer gave them. */
function configFacts(ctx, facts, configs, skipped) {
  const editor = homeLib.service(ctx, 'configEditor');
  if (!editor || typeof editor.configuration !== 'function') {
    skipped.push('配置：当前 DSH 没有 configEditor 服务');
    return;
  }
  for (const item of editor.configuration()) {
    const options = (item && item.entry && item.entry.options) || {};
    if (!options.id) continue;
    const id = String(options.id);
    if (!scope.CONFIG_SET.has(id)) continue;
    const config = item && item.override;
    if (!config || typeof config !== 'object' || Array.isArray(config)) continue;
    if (Object.keys(config).length === 0) continue;
    facts['config:' + id] = { name: String(options.name || ''), config: clone(config) };
    configs.push({ id, keys: Object.keys(config) });
  }
}

/** Installed plugins, as the list the other machines pick from. */
async function pluginInventory(ctx, plugins, skipped) {
  const manager = homeLib.service(ctx, 'pluginManager');
  if (!manager || typeof manager.listBundles !== 'function') {
    skipped.push('插件：当前 DSH 没有 pluginManager 服务');
    return;
  }
  for (const row of await manager.listBundles()) {
    if (!row || !row.installed || !row.source) continue;
    const value = { name: String(row.name), spec: String(row.source), enabled: Boolean(row.enabled) };
    // A path on this disk is not something another machine can install. Reporting it
    // once is the difference between "did not travel" and "disappeared".
    if (scope.isLocalSpec(value)) {
      skipped.push(row.name + ' 是本机路径（' + value.spec + '），别的机器装不了，没有进清单');
      continue;
    }
    plugins.push(value);
  }
  plugins.sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * Read this machine's snapshot.
 * @param ctx Host plugin context.
 * @param where Result of home.contextOf.
 * @returns The snapshot document.
 */
async function capture(ctx, where) {
  const facts = {};
  const configs = [];
  const plugins = [];
  const skipped = [];
  configFacts(ctx, facts, configs, skipped);
  await pluginInventory(ctx, plugins, skipped);
  configs.sort((left, right) => left.id.localeCompare(right.id));
  return {
    format: FORMAT,
    createdAt: new Date().toISOString(),
    machine: os.hostname(),
    platform: process.platform,
    dsh: dshVersion(),
    originProfile: where.profile.name,
    facts,
    configs,
    plugins,
    skipped,
  };
}

/**
 * Read a relay document, tolerating the shapes older versions wrote.
 *
 * Old snapshots carry file and plugin facts in `facts` and no `plugins` list;
 * the scope filter drops what this version does not move, and a missing list
 * reads as empty. The format string stays the same so an existing relay lands.
 */
function parse(value) {
  const doc = typeof value === 'string' ? JSON.parse(value) : value;
  if (!doc || typeof doc !== 'object') throw new Error('快照不是一个对象');
  if (doc.format !== FORMAT) throw new Error('快照格式不认识: ' + String(doc.format || '(空)'));
  if (!doc.facts || typeof doc.facts !== 'object' || Array.isArray(doc.facts)) throw new Error('快照缺少 facts');
  if (!Array.isArray(doc.plugins)) doc.plugins = [];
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
    value.facts = scope.filter(value.facts).facts;
    value.declined = value.declined || {};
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
    facts: scope.filter(doc.facts || {}).facts,
    declined: declined || {},
  };
  fs.writeFileSync(basePath(stateDir), JSON.stringify(value) + '\n');
  return value;
}

/**
 * The relay-facing shape of a snapshot.
 *
 * `configs` is page detail and `skipped` names paths on this disk; neither leaves
 * the machine. A publish carries the header, the two facts and the plugin list.
 */
function surface(doc) {
  return {
    format: doc.format,
    createdAt: doc.createdAt,
    machine: doc.machine,
    platform: doc.platform,
    dsh: doc.dsh,
    originProfile: doc.originProfile,
    facts: doc.facts || {},
    plugins: doc.plugins || [],
  };
}

function count(facts) {
  return Object.keys(facts || {}).length;
}

module.exports = { FORMAT, basePath, capture, clone, count, dshVersion, parse, readBase, surface, writeBase };
