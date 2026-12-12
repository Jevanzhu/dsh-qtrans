'use strict';

/**
 * Filling something in, on this machine, with this version and this platform.
 *
 * Configuration is never written as text: it goes through the Host's configEditor,
 * which validates it against the running DSH and writes the profile patch.
 * Plugins are installed only when a person picks them from the relay's list; the
 * plugin manager resolves the spec for this platform and owns rollback.
 */

const homeLib = require('./home.js');

/** Why a fact was left alone, in the caller's words. */
const REASONS = {
  'entry-missing': '本机没有这个配置条目',
  'name-changed': '条目在本机换了名字',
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
  for (const key of Object.keys(facts || {}).sort()) {
    const value = facts[key];
    const at = key.indexOf(':');
    const kind = at < 0 ? '' : key.slice(0, at);
    const id = at < 0 ? key : key.slice(at + 1);
    try {
      const result = kind === 'config' ? await fillConfig(ctx, id, value || {}) : { status: 'declined', reason: 'unknown-kind' };
      if (result.status === 'applied') applied.push({ key });
      else if (result.status === 'declined') skipped.push({ key, reason: result.reason });
    } catch (error) {
      failed.push({ key, error: error && error.message ? String(error.message) : String(error) });
    }
  }
  return { applied, skipped, failed };
}

/**
 * Install one plugin the relay published, or flip its switch when it is already here.
 *
 * The catalog is a list of what some machine has, not an instruction: this runs
 * only for a row a person ticked, and every refusal is reported per name.
 * @param ctx Host plugin context.
 * @param value One catalog row: name, spec, enabled.
 * @returns { status } — same, switch or installed.
 */
async function installPlugin(ctx, value) {
  const manager = homeLib.service(ctx, 'pluginManager');
  if (!manager || typeof manager.listBundles !== 'function' || typeof manager.installBundle !== 'function') {
    throw new Error('当前 DSH 没有 pluginManager 服务，装不了插件');
  }
  const bundles = await manager.listBundles();
  const row = bundles.find((candidate) => candidate && candidate.name === value.name);
  if (row && row.source === value.spec) {
    if (Boolean(row.enabled) === Boolean(value.enabled)) return { status: 'same' };
    const listed = typeof manager.listPlugins === 'function' ? await manager.listPlugins() : [];
    const target = listed.find((candidate) => candidate && candidate.moduleName === value.name && candidate.patchId);
    if (!target) throw new Error('这个插件不可寻址，改不了开关');
    const outcome = (await manager.setPluginEnabled(target.entryId, Boolean(value.enabled))) || {};
    if (outcome.application === 'failed' || outcome.application === 'cancelled') {
      const error = outcome.error || {};
      throw new Error(String(error.diagnostic || error.code || '改插件开关失败'));
    }
    return { status: 'switch' };
  }
  const result = (await manager.installBundle(value.spec, { saveExact: true, enabled: Boolean(value.enabled) })) || {};
  if (result.application === 'failed' || result.application === 'cancelled') {
    const error = result.error || {};
    throw new Error(String(error.diagnostic || error.code || '安装失败'));
  }
  return { status: 'installed' };
}

module.exports = { REASONS, installPlugin, materialize };
