'use strict';

/**
 * End-to-end sync against a minimal WebDAV server: two shared config entries,
 * a plugin catalog that is published but never installed by itself, conflicts,
 * and archives.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const homeLib = require('../lib/home.js');
const port = require('../lib/port.js');
const state = require('../lib/state.js');
const { clone, run, startDav, write } = require('./support.js');

const PI = { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai' };
const MARKET = { id: 'plugin-market', name: '@deepseek-ai/dsh-plugin-market' };
const OTHER = { id: 'permission', name: '@deepseek-ai/dsh-permission' };

function machine(prefix, options) {
  const settings = options || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-sync-' + prefix + '-'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'profiles', 'desktop'), { recursive: true });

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
    // A successful install changes the inventory, which is what the next capture reads.
    async installBundle(spec, installOptions) {
      calls.installs.push({ spec, options: installOptions });
      const at = spec.lastIndexOf('@');
      const name = at > 0 ? spec.slice(0, at) : spec;
      const existing = bundles.find((row) => row.name === name);
      const enabled = Boolean(installOptions && installOptions.enabled);
      if (existing) {
        existing.source = spec;
        existing.installed = true;
        existing.enabled = enabled;
      } else {
        bundles.push({ name, installed: true, enabled, source: spec });
      }
      return { application: 'applied' };
    },
    async setPluginEnabled(id, enabled) {
      calls.toggles.push({ id, enabled });
      const name = String(id).replace(/^entry:/, '');
      const row = bundles.find((candidate) => candidate.name === name);
      if (row) row.enabled = enabled;
    },
  };

  const ctx = {
    configEditor: editor,
    pluginManager: manager,
    profileContext: { name: 'desktop', home, dir: path.join(home, 'profiles', 'desktop') },
  };
  return { root, home, ctx, where: homeLib.contextOf(ctx), calls, rows, bundles };
}

function settingsOf(davUrl, patch) {
  return {
    webdav: { url: davUrl, username: 'tester', passwordEnv: '', prefix: 'qtrans' },
    keep: { perSlot: 0, total: 0 },
    ...(patch || {}),
  };
}

const PI_CONFIG = { providers: { ccats: { apiKeyEnv: 'CCATS_API_KEY', api: 'openai-completions' } } };
const MARKET_CONFIG = { indexes: ['https://example.test/index.json'] };

async function testPushThenPull() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {
      rows: [
        { ...PI, config: PI_CONFIG },
        { ...MARKET, config: MARKET_CONFIG },
        { ...OTHER, config: { preset: '全盘访问' } },
      ],
      bundles: [
        { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.90.1' },
        { name: 'dsh-qtrans', installed: true, enabled: true, source: 'link:G:/work/DSH-QTrans' },
      ],
    });
    const pushed = await port.push(a.ctx, a.where, settings, {});
    assert.equal(pushed.facts, 2, '只有两条共享配置上传，别的条目一条不碰');
    assert.equal(pushed.plugins, 1, '插件清单一起发布');
    const stored = JSON.parse(dav.store.get('/dav/qtrans/state.json'));
    assert.deepEqual(Object.keys(stored.facts).sort(), ['config:llm-pi-ai', 'config:plugin-market']);
    assert.deepEqual(stored.plugins, [{ name: 'dsh-context', spec: 'dsh-context@0.90.1', enabled: true }]);
    assert.equal(Object.hasOwn(stored, 'skipped'), false, '本机路径的说明不出门');
    assert.equal(Object.hasOwn(stored, 'configs'), false, '页面用的键数不出门');
    assert.equal(JSON.stringify(stored).indexOf('link:'), -1, '快照里没有本机路径');

    const b = machine('b', { rows: [{ ...PI, config: {} }, { ...MARKET, config: {} }], bundles: [] });
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.equal(pulled.wrote.length, 2);
    assert.deepEqual(b.rows[0].config, PI_CONFIG, '两条配置按本机 configEditor 落地');
    assert.deepEqual(b.rows[1].config, MARKET_CONFIG);
    assert.deepEqual(b.calls.installs, [], '拉取不装插件');
    assert.deepEqual(b.bundles, []);

    const seen = await port.status(b.ctx, b.where, settings, {});
    assert.equal(seen.plugins.counts.install, 1, '清单里的插件显示为可安装');
    assert.deepEqual(seen.plugins.rows[0], { name: 'dsh-context', spec: 'dsh-context@0.90.1', enabled: true, state: 'install' });
  } finally {
    await dav.close();
  }
}

async function testInstallPickedPluginsOnly() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {
      rows: [{ ...PI, config: PI_CONFIG }],
      bundles: [{ name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.90.1' }],
    });
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', { rows: [{ ...PI, config: {} }], bundles: [] });
    await port.pull(b.ctx, b.where, settings, {});

    const result = await port.install(b.ctx, settings, ['dsh-context', 'not-in-list'], {});
    assert.deepEqual(result.results.map((row) => row.ok), [true, false]);
    assert.equal(result.results[1].error, '中转站清单里没有这个插件');
    assert.deepEqual(b.calls.installs, [{ spec: 'dsh-context@0.90.1', options: { saveExact: true, enabled: true } }]);
    assert.equal(b.bundles[0].name, 'dsh-context');
  } finally {
    await dav.close();
  }
}

/** The catalog is a union, and a newer version wins the same way it always did. */
async function testCatalogMergesAsUnion() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {
      rows: [{ ...PI, config: PI_CONFIG }],
      bundles: [
        { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.90.1' },
        { name: 'only-a', installed: true, enabled: true, source: 'only-a@1.0.0' },
      ],
    });
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', {
      rows: [{ ...PI, config: { providers: {} } }],
      bundles: [{ name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.91.0' }],
    });
    await port.push(b.ctx, b.where, settings, { force: true });
    const stored = JSON.parse(dav.store.get('/dav/qtrans/state.json'));
    const byName = new Map(stored.plugins.map((row) => [row.name, row.spec]));
    assert.equal(byName.get('dsh-context'), 'dsh-context@0.91.0', '同名的取版本高的');
    assert.equal(byName.get('only-a'), 'only-a@1.0.0', '另一台没有的插件留在清单里');
  } finally {
    await dav.close();
  }
}

async function testConflictIsHeldOnPull() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...PI, config: { providers: { v: 1 } } }] });
    await port.push(a.ctx, a.where, settings, {});
    const b = machine('b', { rows: [{ ...PI, config: {} }] });
    await port.pull(b.ctx, b.where, settings, {});

    b.rows[0].config = { providers: { v: 2 } };
    a.rows[0].config = { providers: { v: 3 } };
    await port.push(a.ctx, a.where, settings, {});
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.equal(pulled.wrote.length, 0, '两边都改过的不落地');
    assert.equal(pulled.pending.length, 1);
    assert.deepEqual(b.rows[0].config, { providers: { v: 2 } }, '本机的值留着');
  } finally {
    await dav.close();
  }
}

async function testPushRefusesToClobber() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...PI, config: { providers: { v: 1 } } }] });
    await port.push(a.ctx, a.where, settings, {});
    const b = machine('b', { rows: [{ ...PI, config: { providers: { v: 1 } } }] });
    await port.pull(b.ctx, b.where, settings, {});
    a.rows[0].config = { providers: { v: 2 } };
    await port.push(a.ctx, a.where, settings, {});
    await assert.rejects(port.push(b.ctx, b.where, settings, {}), /中转站有本机没见过的改动/);
  } finally {
    await dav.close();
  }
}

async function testPullKeepsLocalChanges() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...PI, config: { providers: { v: 1 } } }, { ...MARKET, config: MARKET_CONFIG }] });
    await port.push(a.ctx, a.where, settings, {});
    const b = machine('b', { rows: [{ ...PI, config: {} }, { ...MARKET, config: {} }] });
    await port.pull(b.ctx, b.where, settings, {});

    a.rows[0].config = { providers: { v: 9 } };
    await port.push(a.ctx, a.where, settings, {});
    b.rows[1].config = { indexes: ['https://local.test/index.json'] };
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.equal(pulled.wrote.length, 1, '只搬中转站动过的那条');
    assert.deepEqual(b.rows[0].config, { providers: { v: 9 } });
    assert.deepEqual(b.rows[1].config, { indexes: ['https://local.test/index.json'] }, '本机改过的没被盖');
    assert.equal(pulled.unsent.length, 1);
  } finally {
    await dav.close();
  }
}

async function testDeclinedFactStaysOut() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...PI, config: PI_CONFIG }, { ...MARKET, config: MARKET_CONFIG }] });
    await port.push(a.ctx, a.where, settings, {});
    const b = machine('b', { rows: [{ ...MARKET, config: {} }] });
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(pulled.skipped.map((row) => row.key), ['config:llm-pi-ai']);
    const base = state.readBase(b.where.stateDir);
    assert.equal(base.declined['config:llm-pi-ai'], 'entry-missing');
    assert.equal(Object.hasOwn(base.facts, 'config:llm-pi-ai'), false);
  } finally {
    await dav.close();
  }
}

async function testFailedFactNeverReachesTheBaseline() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...PI, config: PI_CONFIG }] });
    await port.push(a.ctx, a.where, settings, {});
    const b = machine('b', { rows: [{ ...PI, config: {} }] });
    b.ctx.configEditor.edit = async () => {
      throw new Error('configEditor 拒绝');
    };
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.equal(pulled.failed.length, 1);
    assert.equal(state.readBase(b.where.stateDir).facts['config:llm-pi-ai'], undefined);
    const seen = await port.status(b.ctx, b.where, settings, {});
    assert.equal(seen.diff.counts.pull, 1, '没写成的下回还会再试');
  } finally {
    await dav.close();
  }
}

async function testOldSnapshotFactsAreFiltered() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    dav.store.set(
      '/dav/qtrans/state.json',
      JSON.stringify({
        format: state.FORMAT,
        createdAt: '2026-12-01T00:00:00.000Z',
        machine: 'old',
        platform: 'win32',
        originProfile: 'desktop',
        facts: {
          'config:llm-pi-ai': { name: PI.name, config: PI_CONFIG },
          'config:permission': { name: OTHER.name, config: { preset: 'x' } },
          'AGENTS.md': '# old\n',
          'plugin:old': { spec: 'old@1.0.0', enabled: true },
        },
      })
    );
    const b = machine('b', { rows: [{ ...PI, config: {} }, { ...OTHER, config: {} }] });
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(pulled.wrote, ['config:llm-pi-ai'], '旧版本留下的条目一条都不落地');
    assert.deepEqual(b.rows[1].config, {}, '权限条目原样');
    const seen = await port.status(b.ctx, b.where, settings, {});
    assert.equal(seen.remote.outOfScope, 3);
  } finally {
    await dav.close();
  }
}

async function testPullWithoutRemote() {
  const dav = await startDav();
  try {
    const b = machine('b', { rows: [{ ...PI, config: {} }] });
    await assert.rejects(port.pull(b.ctx, b.where, settingsOf(dav.url), {}), /还没有快照/);
  } finally {
    await dav.close();
  }
}

async function testUnconfigured() {
  const b = machine('b', {});
  const seen = await port.status(b.ctx, b.where, { webdav: { url: '' } }, {});
  assert.match(seen.remoteError, /还没有配置 WebDAV/);
}

async function testPing() {
  const dav = await startDav();
  try {
    const result = await port.ping(settingsOf(dav.url), {});
    assert.ok(result.ms >= 0);
    assert.equal(dav.store.has('/dav/qtrans/probe.json'), false, '探针用完就删');
  } finally {
    await dav.close();
  }
}

async function testPushWritesArchive() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url, { keep: { perSlot: 5, total: 30 } });
    const a = machine('a', { rows: [{ ...PI, config: PI_CONFIG }] });
    const pushed = await port.push(a.ctx, a.where, settings, {});
    assert.ok(pushed.archive);
    const keys = [...dav.store.keys()].filter((key) => key.indexOf('/dav/qtrans/archive/') === 0);
    assert.equal(keys.length, 1);
    const doc = JSON.parse(dav.store.get(keys[0]));
    assert.deepEqual(Object.keys(doc.facts), ['config:llm-pi-ai']);
    assert.deepEqual(doc.plugins, []);
  } finally {
    await dav.close();
  }
}

async function testArchiveOffWritesNothing() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...PI, config: PI_CONFIG }] });
    const pushed = await port.push(a.ctx, a.where, settings, {});
    assert.equal(pushed.archive, '');
    assert.equal([...dav.store.keys()].filter((key) => key.indexOf('/archive/') >= 0).length, 0);
  } finally {
    await dav.close();
  }
}

async function testRestoreArchive() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url, { keep: { perSlot: 5, total: 30 } });
    const a = machine('a', { rows: [{ ...PI, config: { providers: { v: 1 } } }] });
    await port.push(a.ctx, a.where, settings, {});
    a.rows[0].config = { providers: { v: 2 } };
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', { rows: [{ ...PI, config: {} }] });
    await port.pull(b.ctx, b.where, settings, {});
    const list = await port.archives(settings, {});
    assert.equal(list.rows.length, 2);
    const older = list.rows[list.rows.length - 1];
    const restored = await port.pull(b.ctx, b.where, settings, { archive: older.name });
    assert.equal(restored.restored, true);
    assert.deepEqual(b.rows[0].config, { providers: { v: 1 } });
    assert.deepEqual(b.calls.installs, []);
  } finally {
    await dav.close();
  }
}

async function testDeleteArchive() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url, { keep: { perSlot: 5, total: 30 } });
    const a = machine('a', { rows: [{ ...PI, config: PI_CONFIG }] });
    await port.push(a.ctx, a.where, settings, {});
    const list = await port.archives(settings, {});
    const gone = await port.removeArchive(settings, list.rows[0].name, {});
    assert.equal(gone.rows.length, 0);
  } finally {
    await dav.close();
  }
}

async function testOldFactsAreCarriedNotDeleted() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    dav.store.set(
      '/dav/qtrans/state.json',
      JSON.stringify({
        format: state.FORMAT,
        createdAt: '2026-12-01T00:00:00.000Z',
        machine: 'old',
        platform: 'win32',
        originProfile: 'desktop',
        facts: {
          'config:llm-pi-ai': { name: PI.name, config: { providers: { old: {} } } },
          'AGENTS.md': '# old\n',
          'plugin:old': { spec: 'old@1.0.0', enabled: true },
        },
      })
    );
    const a = machine('a', { rows: [{ ...PI, config: PI_CONFIG }] });
    const pushed = await port.push(a.ctx, a.where, settings, { force: true });
    assert.equal(pushed.facts, 1, '计数只算两条共享配置');
    const stored = JSON.parse(dav.store.get('/dav/qtrans/state.json'));
    assert.equal(stored.facts['AGENTS.md'], '# old\n', '旧版本的文件事实原样留着');
    assert.deepEqual(stored.facts['plugin:old'], { spec: 'old@1.0.0', enabled: true });
  } finally {
    await dav.close();
  }
}
const tests = [
  testPushThenPull,
  testOldFactsAreCarriedNotDeleted,
  testInstallPickedPluginsOnly,
  testCatalogMergesAsUnion,
  testConflictIsHeldOnPull,
  testPushRefusesToClobber,
  testPullKeepsLocalChanges,
  testDeclinedFactStaysOut,
  testFailedFactNeverReachesTheBaseline,
  testOldSnapshotFactsAreFiltered,
  testPullWithoutRemote,
  testUnconfigured,
  testPing,
  testPushWritesArchive,
  testArchiveOffWritesNothing,
  testRestoreArchive,
  testDeleteArchive,
];

run(tests);
