'use strict';

/**
 * Filling a fact in, on this machine, with this version and this platform.
 *
 * Configuration is never written as text: it goes through the Host's
 * configEditor, which validates it against the running DSH and writes the
 * profile patch. Plugins go through the plugin manager, which resolves them for
 * this platform and owns rollback. Only the file facts are written by hand.
 */

const files = require('./files.js');
const homeLib = require('./home.js');

/** Why a fact was left alone, in the caller's words. */
const REASONS = {
  'entry-missing': '本机没有这个配置条目',
  'name-changed': '条目在本机换了名字',
  unaddressable: '这个插件不可寻址，改不了开关',
  'no-service': '本机没有对应的 Host 服务',
  same: '已经一致',
};

function messageOf(error) {
  if (!error) return '未知错误';
  return error.message ? String(error.message) : String(error);
}

async function fillConfig(ctx, id, value) {
  const editor = homeLib.service(ctx, 'configEditor');
  if (!editor || typeof editor.configuration !== 'function' || typeof editor.edit !== 'function') {
    return { status: 'declined', reason: 'no-service' };
  }
  const item = editor.configuration().find((candidate) => {
    const options = (candidate && candidate.entry && candidate.entry.options) || {};
    return options.id === id;
  });
  if (!item) return { status: 'declined', reason: 'entry-missing' };
  const actual = String((item.entry.options && item.entry.options.name) || '');
  if (value.name && actual && value.name !== actual) return { status: 'declined', reason: 'name-changed' };
  await editor.edit(item.entry, () => structuredClone(value.config));
  return { status: 'applied' };
}

async function fillPlugin(ctx, name, value) {
  const manager = homeLib.service(ctx, 'pluginManager');
  if (!manager || typeof manager.listBundles !== 'function' || typeof manager.installBundle !== 'function') {
    return { status: 'declined', reason: 'no-service' };
  }
  const row = (await manager.listBundles()).find((candidate) => candidate && candidate.name === name);
  if (row && row.source === value.spec) {
    if (Boolean(row.enabled) === Boolean(value.enabled)) return { status: 'same' };
    const listed = typeof manager.listPlugins === 'function' ? await manager.listPlugins() : [];
    const target = listed.find((candidate) => candidate && candidate.moduleName === name && candidate.patchId);
    if (!target) return { status: 'declined', reason: 'unaddressable' };
    await manager.setPluginEnabled(target.entryId, Boolean(value.enabled));
    return { status: 'applied' };
  }
  const result = (await manager.installBundle(value.spec, { saveExact: true, enabled: Boolean(value.enabled) })) || {};
  if (result.application === 'failed' || result.application === 'cancelled') {
    const error = result.error || {};
    throw new Error(String(error.diagnostic || error.code || '安装失败'));
  }
  return { status: 'applied' };
}

/**
 * Fill the given facts in.
 * @param ctx Host plugin context.
 * @param where Result of home.contextOf.
 * @param facts Fact map, key to value.
 * @returns What was applied, what was left alone with a reason, what failed.
 */
async function materialize(ctx, where, facts) {
  const applied = [];
  const skipped = [];
  const failed = [];
  for (const key of Object.keys(facts).sort()) {
    const value = facts[key];
    const kind = key.slice(0, key.indexOf(':'));
    const id = key.slice(key.indexOf(':') + 1);
    try {
      if (files.isFileKey(key)) {
        files.writeText(where.home, id, String(value));
        applied.push({ key });
        continue;
      }
      const result = kind === 'config' ? await fillConfig(ctx, id, value || {}) : kind === 'plugin' ? await fillPlugin(ctx, id, value || {}) : { status: 'declined', reason: 'unknown-kind' };
      if (result.status === 'applied') applied.push({ key });
      else skipped.push({ key, reason: result.reason });
    } catch (error) {
      failed.push({ key, error: messageOf(error) });
    }
  }
  return { applied, skipped, failed };
}

/** A file the relay no longer has goes away; a config or plugin fact never does. */
function remove(where, key) {
  if (!files.isFileKey(key)) return { status: 'kept' };
  return { status: files.removeFile(where.home, files.relOf(key)) ? 'removed' : 'absent' };
}

module.exports = { REASONS, materialize, remove };
