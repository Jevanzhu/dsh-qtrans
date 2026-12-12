'use strict';

/**
 * One machine's desktop profile becomes another machine's web profile: facts carry
 * no profile dimension, the two shared entries land in the target's own rows, and
 * the plugin catalog is only a list — installing stays a decision on this machine.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const homeLib = require('../lib/home.js');
const port = require('../lib/port.js');
const state = require('../lib/state.js');
const { clone, run, startDav, write } = require('./support.js');

const SHA = 'a4e6c518c85876791612ec31b4816d25c0ccd6ae';
const PURGE = 'github:kingcharleslzy-ai/dsh-purge#' + SHA;
const INDEX_A = 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json';
const INDEX_B = 'https://kingcharleslzy-ai.github.io/dsh-purge/index.json';

function machine(name, profile, options) {
  const settings = options || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-cross-' + name + '-'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'profiles', profile), { recursive: true });

  const rows = settings.rows || [];
  const bundles = settings.bundles || [];
  const calls = { edits: [], installs: [], toggles: [] };

  const editor = {
    configuration() {
      return rows.map((row) => ({
        entry: { options: { id: row.id, name: row.name } },
        inherited: {},
        override: clone(row.config),
      }));
    },
    async edit(entry, change) {
      const row = rows.find((candidate) => candidate.id === entry.options.id);
      if (!row) throw new Error('entry is gone');
      row.config = change(clone(row.config), {});
      calls.edits.push({ id: row.id, config: clone(row.config) });
    },
  };

  const manager = {
    async listBundles() {
      return bundles;
    },
    async listPlugins() {
      return bundles
        .filter((row) => row.installed)
        .map((row) => ({ moduleName: row.name, patchId: row.name, entryId: 'entry:' + row.name, enabled: row.enabled }));
    },
    async installBundle(spec, installOptions) {
      calls.installs.push({ spec, options: installOptions });
      return { application: 'applied' };
    },
    async setPluginEnabled(id, enabled) {
      calls.toggles.push({ id, enabled });
    },
  };

  const ctx = {
    configEditor: editor,
    pluginManager: manager,
    profileContext: { name: profile, home, dir: path.join(home, 'profiles', profile) },
  };
  return { root, home, ctx, where: homeLib.contextOf(ctx), calls, rows, bundles };
}

function settingsOf(davUrl) {
  return { webdav: { url: davUrl, username: 'tester', passwordEnv: '', prefix: 'qtrans' }, keep: { perSlot: 0, total: 0 } };
}

function desktopMachine() {
  return machine('desktop', 'desktop', {
    rows: [
      {
        id: 'agent-default-model',
        name: '@deepseek-ai/dsh-agent-default-model',
        config: { provider: 'ccats', model: 'deepseek-v4-pro' },
      },
      {
        id: 'llm-pi-ai',
        name: '@deepseek-ai/dsh-llm-pi-ai',
        config: { providers: { ccats: { apiKeyEnv: 'CCATS_API_KEY', api: 'openai-completions' } } },
      },
      {
        id: 'permission',
        name: '@deepseek-ai/dsh-permission',
        config: { defaultPreset: 'danger-full-access', approval: 'never' },
      },
      {
        id: 'plugin-market',
        name: '@deepseek-ai/dsh-plugin-market',
        config: { indexes: [INDEX_A, INDEX_B] },
      },
    ],
    bundles: [
      { name: 'dsh-context', version: '0.90.1', installed: true, enabled: true, source: 'dsh-context@0.90.1' },
      { name: 'dsh-purge-community', version: '0.3.0', installed: true, enabled: true, source: PURGE },
    ],
  });
}

function webMachine() {
  return machine('web', 'web', {
    rows: [
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: {} },
      { id: 'permission', name: '@deepseek-ai/dsh-permission', config: {} },
      { id: 'plugin-market', name: '@deepseek-ai/dsh-plugin-market', config: {} },
    ],
    bundles: [{ name: 'dsh-context', version: '0.78.1', installed: true, enabled: true, source: 'dsh-context@0.78.1' }],
  });
}

function rowOf(box, id) {
  return box.rows.find((row) => row.id === id);
}

async function testDesktopToWeb() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const desktop = desktopMachine();
    const pushed = await port.push(desktop.ctx, desktop.where, settings, {});
    assert.equal(pushed.facts, 2, '只有两条共享配置上传');
    assert.equal(pushed.plugins, 2, '插件清单一起发布');

    const web = webMachine();
    const pulled = await port.pull(web.ctx, web.where, settings, {});
    assert.deepEqual(pulled.wrote, ['config:plugin-market'], '只落地本机能表示的那一条');
    assert.deepEqual(
      pulled.skipped.map((row) => ({ key: row.key, reason: row.reason })),
      [{ key: 'config:llm-pi-ai', reason: 'entry-missing' }],
      '本机没有这个条目就报出来'
    );
    assert.deepEqual(web.calls.installs, [], '拉取不装任何插件');

    assert.deepEqual(rowOf(web, 'plugin-market').config.indexes, [INDEX_A, INDEX_B], '索引源落进本机自己的条目');
    assert.deepEqual(rowOf(web, 'permission').config, {}, '范围之外的权限配置原样');
    assert.deepEqual(rowOf(web, 'agent-default-model').config, {}, '默认模型由每台机器自己决定');

    const seen = await port.status(web.ctx, web.where, settings, {});
    assert.equal(seen.plugins.counts.update, 1, '本机版本低，显示可更新');
    assert.equal(seen.plugins.counts.install, 1, '本机没有的显示可安装');
    assert.equal(seen.diff.counts.same, 1, 'plugin-market 已一致；跳过的条目不再参与比较');

    const snapshot = JSON.parse(dav.store.get('/dav/qtrans/state.json'));
    assert.equal(snapshot.originProfile, 'desktop');
    assert.equal(port.keyOf(settings), 'qtrans/state.json', '快照路径里没有 profile 段');

    const recaptured = await state.capture(web.ctx, web.where);
    assert.equal(recaptured.originProfile, 'web');
    assert.deepEqual(recaptured.facts['config:plugin-market'].config.indexes, [INDEX_A, INDEX_B], '同一条事实现在由 web profile 表示');
    assert.deepEqual(recaptured.plugins, [{ name: 'dsh-context', spec: 'dsh-context@0.78.1', enabled: true }], '清单读的是本机装了什么');
  } finally {
    await dav.close();
  }
}

async function testSecondPullIsNoOp() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const desktop = desktopMachine();
    await port.push(desktop.ctx, desktop.where, settings, {});
    const web = webMachine();
    await port.pull(web.ctx, web.where, settings, {});

    const again = await port.pull(web.ctx, web.where, settings, {});
    assert.deepEqual(again.wrote, []);
    assert.deepEqual(web.calls.installs, []);
  } finally {
    await dav.close();
  }
}

const tests = [testDesktopToWeb, testSecondPullIsNoOp];

run(tests);
