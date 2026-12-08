'use strict';

/**
 * Filling a fact in, on this machine, with this version and this platform.
 *
 * Configuration is never written as text: it goes through the Host's
 * configEditor, which validates it against the running DSH and writes the
 * profile patch. Plugins go through the plugin manager, which resolves them for
 * this platform and owns rollback. Only the file facts are written by hand.
 */

const { messageOf } = require('./errors.js');
const files = require('./files.js');
const homeLib = require('./home.js');

/** Why a fact was left alone, in the caller's words. */
const REASONS = {
  'entry-missing': '本机没有这个配置条目',
  'name-changed': '条目在本机换了名字',
  unaddressable: '这个插件不可寻址，改不了开关',
  'no-service': '本机没有对应的 Host 服务',
  'unknown-kind': '这条事实的类型不认识',
  same: '已经一致',
};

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
    const outcome = (await manager.setPluginEnabled(target.entryId, Boolean(value.enabled))) || {};
    if (outcome.application === 'failed' || outcome.application === 'cancelled') {
      const error = outcome.error || {};
      throw new Error(String(error.diagnostic || error.code || '改插件开关失败'));
    }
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
    // A file key is a path with no colon in it; only the two namespaced kinds
    // carry one.
    const at = key.indexOf(':');
    const kind = at < 0 ? '' : key.slice(0, at);
    const id = at < 0 ? key : key.slice(at + 1);
    try {
      if (files.isFileKey(key)) {
        files.writeText(where.home, id, String(value));
        applied.push({ key });
        continue;
      }
      let result;
      if (kind === 'config') result = await fillConfig(ctx, id, value || {});
      else if (kind === 'plugin') result = await fillPlugin(ctx, id, value || {});
      else result = { status: 'declined', reason: 'unknown-kind' };
      if (result.status === 'applied') applied.push({ key });
      // The reason travels with its wording: a new rule reaches the page and the
      // command without a second vocabulary to keep in step.
      else skipped.push({ key, reason: result.reason, detail: REASONS[result.reason] || String(result.reason) });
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
