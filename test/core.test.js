'use strict';

/**
 * The snapshot, the three-way comparison, and filling facts in — no network, no DSH host.
 *
 * The sync set is fixed: two config entries travel, the plugin list is a catalog
 * people install from by hand, and nothing else is read.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const autoLib = require('../lib/auto.js');
const credentials = require('../lib/credentials.js');
const homeLib = require('../lib/home.js');
const materialize = require('../lib/materialize.js');
const planLib = require('../lib/plan.js');
const scope = require('../lib/scope.js');
const settingsLib = require('../lib/settings.js');
const state = require('../lib/state.js');
const verdict = require('../lib/verdict.js');
const webdav = require('../lib/webdav.js');
const { clone, run, write } = require('./support.js');

function machine(options) {
  const settings = options || {};
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-core-'));
  const home = path.join(rootDir, 'home');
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
    profileContext: { name: 'desktop', home, dir: path.join(home, 'profiles', 'desktop') },
  };
  return { root: rootDir, home, ctx, where: homeLib.contextOf(ctx), calls, rows, bundles };
}

async function testCaptureConfig() {
  const box = machine({
    rows: [
      {
        id: 'llm-pi-ai',
        name: '@deepseek-ai/dsh-llm-pi-ai',
        config: { providers: { ccats: { apiKeyEnv: 'CCATS_API_KEY', api: 'openai-completions' } } },
      },
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { provider: 'ccats', model: 'm' } },
      { id: 'empty-row', name: 'x', config: {} },
    ],
  });
  const doc = await state.capture(box.ctx, box.where);
  assert.equal(doc.format, state.FORMAT);
  assert.equal(doc.originProfile, 'desktop');
  assert.deepEqual(Object.keys(doc.facts), ['config:llm-pi-ai'], '只有两条共享配置进快照，别的条目连读都不读');
  assert.deepEqual(doc.facts['config:llm-pi-ai'], {
    name: '@deepseek-ai/dsh-llm-pi-ai',
    config: { providers: { ccats: { apiKeyEnv: 'CCATS_API_KEY', api: 'openai-completions' } } },
  });
  assert.deepEqual(doc.configs, [{ id: 'llm-pi-ai', keys: ['providers'] }], '页面拿得到键数');
}

async function testCaptureMarketIndexes() {
  const box = machine({
    rows: [
      {
        id: 'plugin-market',
        name: '@deepseek-ai/dsh-plugin-market',
        config: { indexes: ['https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json'] },
      },
    ],
  });
  const doc = await state.capture(box.ctx, box.where);
  assert.deepEqual(doc.facts['config:plugin-market'].config.indexes, [
    'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json',
  ], '插件市场索引源跟着走');
}

/** The relay publishes what is installed here, never the packages DSH itself ships. */
async function testCapturePluginInventory() {
  const box = machine({
    bundles: [
      { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.90.1' },
      { name: 'dsh-web-app', installed: false, enabled: true, source: 'dsh-web-app@0.90.1' },
      { name: 'dsh-qtrans', installed: true, enabled: true, source: 'link:G:/work/DSH-QTrans' },
    ],
  });
  const doc = await state.capture(box.ctx, box.where);
  assert.deepEqual(doc.plugins, [{ name: 'dsh-context', spec: 'dsh-context@0.90.1', enabled: true }]);
  assert.equal(Object.hasOwn(doc.facts, 'plugin:dsh-context'), false, '插件是清单，不是 fact');
  assert.ok(
    doc.skipped.some((row) => row.indexOf('dsh-qtrans') !== -1 && row.indexOf('本机路径') !== -1),
    '本机路径装不了，要说一声'
  );
  const published = state.surface(doc);
  assert.deepEqual(Object.keys(published).sort(), ['createdAt', 'dsh', 'facts', 'format', 'machine', 'originProfile', 'platform', 'plugins'], '页面细节与本机路径不出门');
  assert.equal(Object.hasOwn(published, 'skipped'), false);
}

/** Only the two shared entries survive the scope, and it says what it left out. */
function testScopeKeepsTwoEntries() {
  const relay = {
    'config:llm-pi-ai': { name: 'a', config: { x: 1 } },
    'config:plugin-market': { name: 'b', config: { y: 2 } },
    'config:agent-default-model': { name: 'c', config: { model: 'm' } },
    'plugin:ctx': { spec: 'ctx@1.0.0', enabled: true },
    'skills/a/SKILL.md': '# a\n',
  };
  const kept = scope.filter(relay);
  assert.deepEqual(Object.keys(kept.facts).sort(), ['config:llm-pi-ai', 'config:plugin-market']);
  assert.deepEqual(kept.dropped.map((row) => row.key).sort(), [
    'config:agent-default-model',
    'plugin:ctx',
    'skills/a/SKILL.md',
  ], '丢掉哪几条要说出来');
  assert.equal(scope.isConfigKey('config:llm-pi-ai'), true);
  assert.equal(scope.isConfigKey('config:permission'), false);
}

function testPlan() {
  const base = { 'config:a': { v: 1 }, 'config:b': { v: 1 }, 'skill:gone.md': 'x' };
  const local = { 'config:a': { v: 1 }, 'config:b': { v: 2 }, 'skill:gone.md': 'x' };
  const remote = { 'config:a': { v: 9 }, 'config:b': { v: 1 }, 'skill:new.md': 'y' };
  const diff = planLib.compare(base, local, remote, {});
  const byKey = new Map(diff.rows.map((row) => [row.key, row.action]));
  assert.equal(byKey.get('config:a'), 'pull', '本机没动、中转站变了');
  assert.equal(byKey.get('config:b'), 'push', '中转站没动、本机变了');
  assert.equal(byKey.get('skill:gone.md'), 'pull', '中转站删了、本机没动过');
  assert.equal(byKey.get('skill:new.md'), 'pull');
  assert.deepEqual(diff.counts, { same: 0, push: 1, pull: 3, conflict: 0 });
}

function testPlanConflictAndDeletion() {
  const base = { 'config:c': { v: 1 }, 'skill:old.md': 'body' };
  const local = { 'config:c': { v: 2 }, 'skill:old.md': 'body' };
  const remote = { 'config:c': { v: 3 } };
  const diff = planLib.compare(base, local, remote, {});
  const byKey = new Map(diff.rows.map((row) => [row.key, row.action]));
  assert.equal(byKey.get('config:c'), 'conflict', '两边都改过且不一样');
  assert.equal(byKey.get('skill:old.md'), 'pull', '中转站删了，本机没动过');
}

/** A version comparison stays a unit, even though the relay no longer settles facts with it. */
function testPlanSettlesPluginVersions() {
  const base = { 'plugin:ctx': { spec: 'ctx@0.90.0', enabled: true } };
  const at = (spec) => ({ 'plugin:ctx': { spec, enabled: true } });
  const options = { resolve: verdict.resolve };
  const behind = planLib.compare(base, at('ctx@0.91.0'), at('ctx@0.92.0'), {}, options);
  assert.equal(behind.rows[0].action, 'pull');
  assert.equal(behind.counts.conflict, 0, '版本能判的就不进挂起');
  assert.equal(planLib.compare(base, at('ctx@0.93.0'), at('ctx@0.92.0'), {}, options).rows[0].action, 'push');
  assert.deepEqual(verdict.plugins({ spec: 'ctx@1.0.0' }, { spec: 'other@2.0.0' }), null, '不是同一个包不比');
  assert.deepEqual(verdict.plugins({ spec: 'ctx@1.0.0-rc.1' }, { spec: 'ctx@1.0.0-rc.2' }), null, '同版本预发布说不准');
}

function testPlanSkipsDeclined() {
  const base = { 'config:c': { v: 1 } };
  const local = { 'config:c': { v: 2 } };
  const remote = { 'config:c': { v: 3 } };
  const diff = planLib.compare(base, local, remote, { 'config:c': 'entry-missing' });
  assert.deepEqual(diff.rows, [], '本机表示不了的事实不参与比较');
}

async function testCaptureWithoutServices() {
  const box = machine({});
  const doc = await state.capture({}, box.where);
  assert.deepEqual(Object.keys(doc.facts), [], '缺服务时不能凭空宣布没有配置');
  assert.deepEqual(doc.plugins, []);
  assert.equal(doc.skipped.length, 2, '两个缺掉的服务各自报一行');
}

/**
 * A Cordis context as a plugin really gets one: reading a property that names a
 * service the plugin did not inject throws, and `ctx.get` is the unchecked way
 * to ask for an optional one.
 */
function cordisContext(services) {
  const present = services || {};
  const target = {
    get(name) {
      return present[name];
    },
  };
  return new Proxy(target, {
    get(object, property) {
      if (property in object) return object[property];
      if (typeof property !== 'string') return Reflect.get(object, property);
      throw new Error('cannot get property "' + property + '" without inject');
    },
  });
}

async function testCaptureThroughCordisContext() {
  const box = machine({ rows: [{ id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: {} } }] });
  const ctx = cordisContext({ configEditor: box.ctx.configEditor });
  const doc = await state.capture(ctx, box.where);
  assert.equal(doc.facts['config:llm-pi-ai'].config.providers !== undefined, true);
  assert.equal(doc.skipped.length, 1, '只有真缺的那个服务报跳过');

  const missing = await materialize.materialize({}, box.where, { 'config:llm-pi-ai': { config: {} } });
  assert.deepEqual(missing.skipped, [{ key: 'config:llm-pi-ai', reason: 'no-service' }], '缺服务是跳过，不是抛出去');
  const unknown = await materialize.materialize(ctx, box.where, { 'plugin:x': { spec: 'x@1', enabled: true } });
  assert.deepEqual(unknown.skipped, [{ key: 'plugin:x', reason: 'unknown-kind' }], '插件不再走事实落地');
}

function testStateDirLivesInHome() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-statedir-'));
  const home = path.join(rootDir, '.dsh');
  fs.mkdirSync(home, { recursive: true });
  const ctx = { profileContext: { name: 'web', home, dir: path.join(home, 'profiles', 'web') } };
  assert.equal(homeLib.stateDirOf(home), path.join(home, 'qtrans'), '插件目录在 DSH home 里面');

  const legacy = homeLib.legacyStateDirOf(home);
  fs.mkdirSync(legacy, { recursive: true });
  write(legacy, 'settings.json', '{"webdav":{"url":"https://dav.example"}}\n');
  const adopted = homeLib.contextOf(ctx);
  assert.equal(adopted.stateDir, path.join(home, 'qtrans'));
  assert.equal(fs.existsSync(legacy), false, '搬完老目录不再挡路');
  assert.match(fs.readFileSync(path.join(adopted.stateDir, 'settings.json'), 'utf8'), /dav\.example/);

  const twinRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-statedir-twin-'));
  const twinHome = path.join(twinRoot, '.dsh');
  fs.mkdirSync(twinHome, { recursive: true });
  const twinCtx = { profileContext: { name: 'web', home: twinHome, dir: path.join(twinHome, 'profiles', 'web') } };
  const twinLegacy = homeLib.legacyStateDirOf(twinHome);
  fs.mkdirSync(twinLegacy, { recursive: true });
  write(twinLegacy, 'settings.json', '{"webdav":{"url":"https://old.example"}}\n');
  write(twinHome, 'qtrans/settings.json', '{"webdav":{"url":"https://dav.example"}}\n');
  const kept = homeLib.contextOf(twinCtx);
  assert.match(fs.readFileSync(path.join(kept.stateDir, 'settings.json'), 'utf8'), /dav\.example/);
  assert.equal(fs.existsSync(twinLegacy), true, '有冲突时老目录原样留着');

  return state.capture({}, kept).then((doc) => {
    assert.equal(
      Object.keys(doc.facts).some((key) => key.indexOf('settings.json') !== -1),
      false,
      '设置不能被快照搬走'
    );
  });
}

async function testMaterializeConfig() {
  const box = machine({ rows: [{ id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: { old: {} } } }] });
  const result = await materialize.materialize(box.ctx, box.where, {
    'config:llm-pi-ai': { name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: { next: {} } } },
    'config:not-here': { name: 'x', config: { a: 1 } },
  });
  assert.deepEqual(result.applied, [{ key: 'config:llm-pi-ai' }]);
  assert.deepEqual(
    result.skipped.map((row) => ({ key: row.key, reason: row.reason })),
    [{ key: 'config:not-here', reason: 'entry-missing' }]
  );
  assert.deepEqual(box.rows[0].config, { providers: { next: {} } }, '写回去的是值，由 configEditor 落盘');
}

async function testInstallPlugin() {
  const box = machine({
    bundles: [
      { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.78.1' },
      { name: 'same-one', installed: true, enabled: false, source: 'same-one@1.0.0' },
    ],
  });
  const installed = await materialize.installPlugin(box.ctx, { name: 'dsh-context', spec: 'dsh-context@0.90.1', enabled: true });
  assert.equal(installed.status, 'installed');
  assert.deepEqual(box.calls.installs[0], { spec: 'dsh-context@0.90.1', options: { saveExact: true, enabled: true } });

  const toggled = await materialize.installPlugin(box.ctx, { name: 'same-one', spec: 'same-one@1.0.0', enabled: true });
  assert.equal(toggled.status, 'switch');
  assert.deepEqual(box.calls.toggles, [{ id: 'entry:same-one', enabled: true }], '源码相同的只改开关');

  const fresh = await materialize.installPlugin(box.ctx, { name: 'fresh', spec: 'fresh@2.0.0', enabled: true });
  assert.equal(fresh.status, 'installed');
}

async function testPluginToggleFailureSurfaces() {
  const box = machine({ bundles: [{ name: 'same-one', installed: true, enabled: false, source: 'same-one@1.0.0' }] });
  box.ctx.pluginManager.setPluginEnabled = async () => ({
    changed: true,
    application: 'failed',
    error: { code: 'nope', diagnostic: '被更高优先级的补丁压住了' },
  });
  await assert.rejects(
    materialize.installPlugin(box.ctx, { name: 'same-one', spec: 'same-one@1.0.0', enabled: true }),
    /更高优先级/
  );
}

function testParse() {
  assert.throws(() => state.parse('{"format":"other","facts":{}}'), /格式不认识/);
  assert.throws(() => state.parse({ format: state.FORMAT }), /缺少 facts/);
  const doc = state.parse({ format: state.FORMAT, facts: { 'skill:a': 'b', 'config:llm-pi-ai': { config: { x: 1 } } } });
  assert.deepEqual(Object.keys(doc.facts).sort(), ['config:llm-pi-ai', 'skill:a'], '解析保留原样，过滤由调用方报告');
  assert.deepEqual(doc.plugins, [], '没有插件清单就是空清单');
}

function testParseMultistatus() {
  const name = '20261207T121503123Z__DEVICE__web__push.json';
  const prefixed =
    '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">' +
    '<d:response><d:href>/dav/qtrans/archive/' + name + '</d:href>' +
    '<d:propstat><d:prop><d:getcontentlength>2048</d:getcontentlength></d:prop></d:propstat></d:response>' +
    '</d:multistatus>';
  const plain =
    '<multistatus xmlns="DAV:"><response><href>/dav/qtrans/archive/' + name + '</href>' +
    '<propstat><prop><getcontentlength>2048</getcontentlength></prop></propstat></response></multistatus>';
  const expected = [{ name, bytes: 2048 }];
  assert.deepEqual(webdav.parseMultistatus(prefixed), expected);
  assert.deepEqual(webdav.parseMultistatus(plain), expected, '默认命名空间一样要认');
}

function testSettingsGuards() {
  const merged = settingsLib.merge(
    { webdav: { url: 'https://dav' } },
    JSON.parse('{"__proto__":{"polluted":true},"webdav":{"username":"me"}}')
  );
  assert.equal(Object.getPrototypeOf(merged), Object.prototype);
  assert.equal({}.polluted, undefined, '原型没有被改写');
  assert.equal(Object.hasOwn(merged, '__proto__'), false, '危险键不落进合并结果');
  assert.equal(merged.webdav.username, 'me');
  assert.equal(merged.webdav.url, 'https://dav', '没提到的键保留');
}

function testSettingsPasswordSources() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-secret-'));
  const config = { webdav: { passwordEnv: 'QTRANS_TEST_PASSWORD' } };
  process.env.QTRANS_TEST_PASSWORD = 'from-env';
  try {
    assert.equal(settingsLib.effective(config, rootDir).webdav.password, 'from-env', '没有页面时用环境变量');
    credentials.write(rootDir, 'stored');
    assert.equal(settingsLib.effective(config, rootDir).webdav.password, 'stored', '本机凭据优先');
    const redacted = settingsLib.redact(settingsLib.effective(config, rootDir));
    assert.equal(redacted.webdav.password, '');
    assert.equal(redacted.webdav.hasPassword, true);
  } finally {
    delete process.env.QTRANS_TEST_PASSWORD;
  }
}

function testLegacyAdoptionRunsOnce() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-adopt-'));
  const home = path.join(rootDir, '.dsh');
  fs.mkdirSync(home, { recursive: true });
  const ctx = { profileContext: { name: 'web', home, dir: path.join(home, 'profiles', 'web') } };
  const first = homeLib.contextOf(ctx);
  const legacy = homeLib.legacyStateDirOf(home);
  fs.mkdirSync(legacy, { recursive: true });
  write(legacy, 'settings.json', '{}\n');
  assert.equal(homeLib.contextOf(ctx).stateDir, first.stateDir);
  assert.equal(fs.existsSync(legacy), true, '进程内只探测一次');
}

/** A settings file from an older version loses the scope keys it no longer has. */
function testLegacySettingsMigrate() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-legacy-settings-'));
  fs.writeFileSync(
    settingsLib.fileOf(rootDir),
    JSON.stringify({
      webdav: { url: 'https://dav.example' },
      scope: { profile: true, instructions: true, presets: false, skills: true },
      include: { config: true, plugins: true, instructions: true, presets: false, skills: true, entries: ['permission'] },
      exclude: { config: ['agent-default-model'] },
      upgraded: ['agent-default-model'],
      installAfterPull: true,
      keep: { perSlot: 3, total: 15 },
    })
  );
  const read = settingsLib.read(rootDir);
  assert.equal(Object.hasOwn(read, 'scope'), false, 'scope 没有读者，迁掉');
  assert.equal(Object.hasOwn(read, 'installAfterPull'), false, '拉取已就地落地');
  assert.equal(Object.hasOwn(read, 'include'), false, '范围固定，清单与组开关都不再有读者');
  assert.equal(Object.hasOwn(read, 'exclude'), false, '留在家名单作废');
  assert.equal(Object.hasOwn(read, 'upgraded'), false, '账本随名单作废');
  assert.deepEqual(read.keep, { perSlot: 3, total: 15 }, '活着的值一个不动');
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsLib.fileOf(rootDir), 'utf8')), read, '迁移写回文件');
  assert.equal(settingsLib.migrate({ webdav: { url: 'x' }, growsLater: 1 }).growsLater, 1, '不认识的键不猜着删');

  settingsLib.write(rootDir, { include: { entries: ['permission'] } });
  const after = JSON.parse(fs.readFileSync(settingsLib.fileOf(rootDir), 'utf8'));
  assert.equal(after.include, undefined, '旧页面 POST 回来的 include 也不会被写回');
}

/** The six numbers are clamped before they drive a timer a person never sees. */
function testAutoLimits() {
  assert.equal(settingsLib.DEFAULTS.auto.enabled, false, '自动保存默认关闭');
  assert.deepEqual(
    autoLib.limitsOf({ auto: {} }),
    { enabled: false, detectSeconds: 300, debounceSeconds: 600, intervalMinutes: 1440, retrySeconds: 600, retryMaxSeconds: 3600, timeoutSeconds: 120 },
    '没填就是默认值，并且取每一档最省的一端'
  );
  const wild = autoLib.limitsOf({ auto: { enabled: 'yes', detectSeconds: 0, debounceSeconds: 99999, intervalMinutes: -5, retrySeconds: 'x' } });
  assert.equal(wild.enabled, true);
  assert.equal(wild.detectSeconds, 5, '下限挡住手改出来的 0');
  assert.equal(wild.debounceSeconds, 600);
  assert.equal(wild.intervalMinutes, 0, '0 是合法值');
  assert.equal(wild.retrySeconds, 600, '读不出数字就回到默认');
}

/** The fingerprint moves for the shared facts and the catalog, and for nothing else. */
async function testAutoFingerprint() {
  const box = machine({
    rows: [
      { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: { a: {} } } },
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { model: 'a' } },
    ],
    bundles: [
      { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.91.0' },
      { name: 'dsh-qtrans', installed: true, enabled: true, source: 'link:G:/work/DSH-QTrans' },
    ],
  });
  const first = await autoLib.fingerprint(box.ctx, box.where);
  assert.equal(await autoLib.fingerprint(box.ctx, box.where), first, '没动过就是同一个指纹');

  box.rows[1].config = { model: 'b' };
  assert.equal(await autoLib.fingerprint(box.ctx, box.where), first, '范围之外的条目变了不算改动');

  box.rows[0].config = { providers: { b: {} } };
  const configChanged = await autoLib.fingerprint(box.ctx, box.where);
  assert.notEqual(configChanged, first, '共享配置变了');

  box.bundles[0].enabled = false;
  const pluginChanged = await autoLib.fingerprint(box.ctx, box.where);
  assert.notEqual(pluginChanged, configChanged, '插件开关变了');

  box.bundles[1].enabled = false;
  assert.equal(await autoLib.fingerprint(box.ctx, box.where), pluginChanged, '本机路径的插件不进指纹');

  write(box.where.stateDir, 'base.json', '{}');
  assert.equal(await autoLib.fingerprint(box.ctx, box.where), pluginChanged, '自己的目录不进指纹');
}

/** The loop is a clock: baseline first, one save per quiet period, backoff after a failure. */
async function testAutoLoop() {
  let now = 1000;
  let printed = 'a';
  let failing = false;
  const saves = [];
  const loop = autoLib.createLoop({
    settings: () => ({ auto: { enabled: true, detectSeconds: 10, debounceSeconds: 30, intervalMinutes: 0, retrySeconds: 30, retryMaxSeconds: 600 } }),
    fingerprint: async () => printed,
    inspect: async () => ({ push: 0 }),
    publish: async () => {
      if (failing) throw new Error('中转站不可达');
      saves.push(now);
      return { facts: 3 };
    },
    clock: { now: () => now, setTimer: () => 1, clearTimer: () => {} },
    log: () => {},
  });

  await loop.tick();
  assert.deepEqual(saves, [], '开机只记基线，不写远端');
  printed = 'b';
  now = 11000;
  await loop.tick();
  now = 21000;
  await loop.tick();
  assert.deepEqual(saves, [], '改动后先等静默期');
  now = 41000;
  await loop.tick();
  assert.deepEqual(saves, [41000], '静默期一过保存一次');
  now = 51000;
  await loop.tick();
  assert.deepEqual(saves, [41000], '没有新改动不重复写');

  printed = 'c';
  now = 61000;
  await loop.tick();
  failing = true;
  now = 91000;
  await loop.tick();
  assert.deepEqual(saves, [41000], '失败的那次没有算成保存');
  assert.equal(loop.snapshot().failures, 1);
  assert.match(loop.snapshot().note, /30 秒后重试/);
  now = 92000;
  await loop.tick();
  assert.deepEqual(saves, [41000], '退避期内不再打中转站');
  failing = false;
  now = 121000;
  await loop.tick();
  assert.equal(saves.length, 2, '退避过后才重试');
  assert.equal(loop.snapshot().failures, 0, '成功即复位');

  const off = autoLib.createLoop({
    settings: () => ({ auto: { enabled: false } }),
    fingerprint: async () => 'x',
    inspect: async () => ({ push: 99 }),
    publish: async () => {
      throw new Error('关了不该跑');
    },
    clock: { now: () => now, setTimer: () => 1, clearTimer: () => {} },
  });
  await off.tick();
  assert.equal(off.snapshot().enabled, false, '关掉时连指纹都不读');
}

/** An edit made before startup is not "already published". */
async function testAutoBootPublishesWhatWasAlreadyChanged() {
  let now = 1000;
  let owed = 2;
  let inspected = 0;
  const saves = [];
  const make = () =>
    autoLib.createLoop({
      settings: () => ({ auto: { enabled: true, detectSeconds: 10, debounceSeconds: 30, intervalMinutes: 0 } }),
      fingerprint: async () => 'unchanged since boot',
      inspect: async () => {
        inspected += 1;
        return { push: owed };
      },
      publish: async () => {
        saves.push(now);
        return { facts: owed };
      },
      clock: { now: () => now, setTimer: () => 1, clearTimer: () => {} },
      log: () => {},
    });

  const loop = make();
  await loop.tick();
  assert.deepEqual(saves, [], '开机第一眼只记基线');
  assert.equal(inspected, 0, '开机不读中转站');
  assert.equal(loop.snapshot().pending, true, '开机欠一次确认');
  now = 20000;
  await loop.tick();
  assert.deepEqual(saves, [], '先等静默期');
  now = 40000;
  await loop.tick();
  assert.deepEqual(saves, [40000], '静默期过、比对确实欠着才补传');
  assert.equal(inspected, 1);
  assert.match(loop.snapshot().note, /补传/);
  assert.equal(loop.snapshot().pending, false, '补传过就不再欠');
  now = 60000;
  await loop.tick();
  assert.deepEqual(saves, [40000], '补传只做一次');

  owed = 0;
  now = 100000;
  const quiet = make();
  await quiet.tick();
  now = 140000;
  await quiet.tick();
  assert.equal(saves.length, 1, '没有欠账就不写');
  assert.equal(quiet.snapshot().pending, false, '比对过就不再欠');

  const offline = autoLib.createLoop({
    settings: () => ({ auto: { enabled: true, detectSeconds: 10, debounceSeconds: 30, intervalMinutes: 0 } }),
    fingerprint: async () => 'unchanged',
    inspect: async () => null,
    publish: async () => {
      throw new Error('问不到就不能写');
    },
    clock: { now: () => now, setTimer: () => 1, clearTimer: () => {} },
  });
  await offline.tick();
  now += 40000;
  await offline.tick();
  assert.equal(offline.snapshot().pending, true, '中转站不可达时这笔账还留着');
}

/** The baseline keeps only the two entries, whatever an older file carried. */
function testBaseKeepsOnlySharedFacts() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-base-'));
  state.writeBase(rootDir, {
    createdAt: '2026-12-13T00:00:00.000Z',
    facts: {
      'config:llm-pi-ai': { config: { a: 1 } },
      'config:permission': { config: { x: 1 } },
      'AGENTS.md': 'x',
      'plugin:ctx': { spec: 'ctx@1', enabled: true },
    },
  });
  const base = state.readBase(rootDir);
  assert.deepEqual(Object.keys(base.facts), ['config:llm-pi-ai']);
  assert.equal(base.createdAt, '2026-12-13T00:00:00.000Z');
}

const tests = [
  testCaptureConfig,
  testCaptureMarketIndexes,
  testCapturePluginInventory,
  testScopeKeepsTwoEntries,
  testPlan,
  testPlanConflictAndDeletion,
  testPlanSettlesPluginVersions,
  testPlanSkipsDeclined,
  testCaptureWithoutServices,
  testCaptureThroughCordisContext,
  testStateDirLivesInHome,
  testMaterializeConfig,
  testInstallPlugin,
  testPluginToggleFailureSurfaces,
  testParse,
  testParseMultistatus,
  testSettingsGuards,
  testSettingsPasswordSources,
  testLegacyAdoptionRunsOnce,
  testLegacySettingsMigrate,
  testAutoLimits,
  testAutoFingerprint,
  testAutoLoop,
  testAutoBootPublishesWhatWasAlreadyChanged,
  testBaseKeepsOnlySharedFacts,
];

run(tests);
