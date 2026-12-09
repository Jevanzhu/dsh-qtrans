'use strict';

/**
 * Facts, three-way comparison, and filling them in — no network, no DSH host.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const autoLib = require('../lib/auto.js');
const credentials = require('../lib/credentials.js');
const files = require('../lib/files.js');
const homeLib = require('../lib/home.js');
const materialize = require('../lib/materialize.js');
const planLib = require('../lib/plan.js');
const scope = require('../lib/scope.js');
const settingsLib = require('../lib/settings.js');
const state = require('../lib/state.js');
const verdict = require('../lib/verdict.js');
const webdav = require('../lib/webdav.js');
const { clone, run, write } = require('./support.js');

const ALL = { config: true, plugins: true, instructions: true, skills: true };

function machine(options) {
  const settings = options || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-core-'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'profiles', 'desktop'), { recursive: true });
  write(home, 'AGENTS.md', '# rules\n');
  write(home, 'skills/demo/SKILL.md', '# demo\n');
  // Neither of these travels any more: the preset directory is legacy, and the
  // injection file belongs to one third-party plugin. They stay on disk so the
  // capture tests can prove they are left out.
  write(home, '.agent-presets/x/preset.yml', 'id: x\n');
  write(home, 'prompt-inject.md', 'inject\n');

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
    async installBundle(spec, options) {
      calls.installs.push({ spec, options });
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
  return { root, home, ctx, where: homeLib.contextOf(ctx), calls, rows, bundles };
}

async function testCaptureConfig() {
  const box = machine({
    rows: [
      {
        id: 'llm-pi-ai',
        name: '@deepseek-ai/dsh-llm-pi-ai',
        config: { providers: { ccats: { apiKeyEnv: 'CCATS_API_KEY', api: 'openai-completions' } } },
      },
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { provider: 'ccats', model: 'deepseek-v4-pro' } },
      { id: 'empty-row', name: 'x', config: {} },
    ],
  });
  const doc = await state.capture(box.ctx, box.where, ALL);
  assert.equal(doc.format, state.FORMAT);
  assert.equal(doc.originProfile, 'desktop');
  assert.deepEqual(Object.keys(doc.facts).filter((key) => key.indexOf('config:') === 0).sort(), [
    'config:agent-default-model',
    'config:llm-pi-ai',
  ], '只收用户设过的值，空配置不进快照');
  assert.deepEqual(doc.facts['config:agent-default-model'], {
    name: '@deepseek-ai/dsh-agent-default-model',
    config: { provider: 'ccats', model: 'deepseek-v4-pro' },
  });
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
  const doc = await state.capture(box.ctx, box.where, ALL);
  assert.deepEqual(doc.facts['config:plugin-market'].config.indexes, [
    'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json',
  ], '插件市场索引源就是这一条配置，跟着配置走');
}

async function testCapturePluginsAndFiles() {
  const box = machine({
    bundles: [
      { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.90.1' },
      { name: 'dsh-web-app', installed: false, enabled: true, source: 'dsh-web-app@0.90.1' },
    ],
  });
  const doc = await state.capture(box.ctx, box.where, ALL);
  assert.deepEqual(doc.facts['plugin:dsh-context'], { spec: 'dsh-context@0.90.1', enabled: true });
  assert.equal(Object.hasOwn(doc.facts, 'plugin:dsh-web-app'), false, '随 DSH 装的包不算本 profile 的依赖');
  assert.equal(doc.facts['AGENTS.md'], '# rules\n');
  assert.equal(doc.facts['skills/demo/SKILL.md'], '# demo\n');
  assert.deepEqual(
    Object.keys(doc.facts).filter((key) => key.indexOf('preset:') === 0 || key.indexOf('instruction:prompt-inject') === 0),
    [],
    '旧预设目录与注入正文都不进快照'
  );
}

/** A plugin installed from a path on this disk is not a fact another machine can use. */
async function testLocalSpecStaysHome() {
  const box = machine({
    bundles: [
      { name: 'dsh-qtrans', installed: true, enabled: true, source: 'link:G:/02_Workspace/01_Codes/DSH-QTrans' },
      { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.91.0' },
    ],
  });
  const doc = await state.capture(box.ctx, box.where, ALL);
  assert.equal(Object.hasOwn(doc.facts, 'plugin:dsh-qtrans'), false, '本机路径不进快照');
  assert.equal(doc.facts['plugin:dsh-context'].spec, 'dsh-context@0.91.0');
  assert.ok(
    doc.skipped.some((row) => row.indexOf('dsh-qtrans') !== -1 && row.indexOf('本机路径') !== -1),
    '不进快照也要说一声，不然看起来像是丢了一条'
  );
}

/** The scope decides both directions, and says which keys it left out. */
function testScopeKeepsOnlyWhatTravels() {
  const relay = {
    'config:a': { name: 'a', config: { x: 1 } },
    'plugin:linky': { spec: 'link:G:/work/linky', enabled: true },
    'plugin:ctx': { spec: 'ctx@1.0.0', enabled: true },
    'preset:.agent-presets/x/preset.yml': 'id: x\n',
    'skills/a/SKILL.md': '# a\n',
  };
  const kept = scope.filter(relay, { config: false, plugins: true, instructions: true, skills: true });
  assert.deepEqual(Object.keys(kept.facts).sort(), ['plugin:ctx', 'skills/a/SKILL.md'], '关掉的组与本机路径都不落地');
  assert.deepEqual(
    kept.dropped.map((row) => row.key).sort(),
    ['config:a', 'plugin:linky', 'preset:.agent-presets/x/preset.yml'],
    '丢掉哪几条要说出来'
  );
}

/** A plugin fact carries its own order, so a version can settle what a base cannot. */
function testPlanSettlesPluginVersions() {
  const base = { 'plugin:ctx': { spec: 'ctx@0.90.0', enabled: true } };
  const at = (spec) => ({ 'plugin:ctx': { spec, enabled: true } });
  const options = { resolve: verdict.resolve };

  const behind = planLib.compare(base, at('ctx@0.91.0'), at('ctx@0.92.0'), {}, options);
  assert.deepEqual(
    behind.rows,
    [{ key: 'plugin:ctx', action: 'pull', resolved: true, note: '中转站的 0.92.0 比本机的 0.91.0 新' }],
    '两边都改过时按版本取高的'
  );
  assert.equal(behind.counts.conflict, 0, '版本能判的就不进挂起');

  const ahead = planLib.compare(base, at('ctx@0.93.0'), at('ctx@0.92.0'), {}, options);
  assert.equal(ahead.rows[0].action, 'push', '本机版本更高就往上传');

  assert.deepEqual(planLib.compare(base, at('ctx@0.90.0'), at('ctx@0.90.0'), {}, options).rows, [
    { key: 'plugin:ctx', action: 'same' },
  ]);
  assert.deepEqual(verdict.plugins({ spec: 'ctx@1.0.0' }, { spec: 'other@2.0.0' }), null, '不是同一个包不比');
  assert.deepEqual(verdict.plugins({ spec: 'ctx@1.0.0-rc.1' }, { spec: 'ctx@1.0.0-rc.2' }), null, '同版本的预发布谁新说不准');

  const git = planLib.compare(
    { 'plugin:g': { spec: 'github:a/b#1111111', enabled: true } },
    { 'plugin:g': { spec: 'github:a/b#2222222', enabled: true } },
    { 'plugin:g': { spec: 'github:a/b#3333333', enabled: true } },
    {},
    options
  );
  assert.equal(git.rows[0].action, 'conflict', '提交号没有可比的大小，仍然挂起');
}

async function testCaptureHonoursInclude() {
  const box = machine({});
  const doc = await state.capture(box.ctx, box.where, { config: false, plugins: false, instructions: true, skills: false });
  assert.deepEqual(Object.keys(doc.facts), ['AGENTS.md']);
}

async function testCaptureWithoutServices() {
  const box = machine({});
  const doc = await state.capture({}, box.where, ALL);
  const kinds = doc.facts ? Object.keys(doc.facts) : [];
  assert.equal(kinds.some((key) => key.indexOf('config:') === 0 || key.indexOf('plugin:') === 0), false, '缺服务时不能凭空宣布没有配置');
  assert.equal(doc.skipped.length, 2, '两个缺掉的服务各自报一行');
  assert.equal(kinds.length, 2, '文件那一半不依赖 Host 服务');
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
  const box = machine({ rows: [{ id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { model: 'm' } }] });
  const ctx = cordisContext({ configEditor: box.ctx.configEditor });
  const doc = await state.capture(ctx, box.where, ALL);
  assert.equal(doc.facts['config:agent-default-model'].config.model, 'm', '可选服务走 ctx.get，不去碰会被注入检查拦下的属性');
  assert.equal(doc.skipped.length, 1, '只有真缺的那个服务报跳过');

  const result = await materialize.materialize(ctx, box.where, { 'plugin:gone': { spec: 'gone@1.0.0', enabled: true } });
  assert.deepEqual(
    result.skipped.map((row) => ({ key: row.key, reason: row.reason })),
    [{ key: 'plugin:gone', reason: 'no-service' }],
    '缺服务是跳过，不是抛出去'
  );
  assert.ok(result.skipped[0].detail, '跳过时连同理由的说法一起给出来');
}

function testStateDirLivesInHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-statedir-'));
  const home = path.join(root, '.dsh');
  fs.mkdirSync(home, { recursive: true });
  const ctx = { profileContext: { name: 'web', home, dir: path.join(home, 'profiles', 'web') } };

  assert.equal(homeLib.stateDirOf(home), path.join(home, 'qtrans'), '插件目录在 DSH home 里面');

  // 老版本把目录放在 home 旁边：进程第一次建上下文就搬进来，已存的设置不至于消失。
  const legacy = homeLib.legacyStateDirOf(home);
  fs.mkdirSync(legacy, { recursive: true });
  write(legacy, 'settings.json', '{"webdav":{"url":"https://dav.example"}}\n');
  const adopted = homeLib.contextOf(ctx);
  assert.equal(adopted.stateDir, path.join(home, 'qtrans'));
  assert.equal(fs.existsSync(legacy), false, '搬完老目录不再挡路');
  assert.match(fs.readFileSync(path.join(adopted.stateDir, 'settings.json'), 'utf8'), /dav\.example/, '搬的是内容');

  // 新目录已经有东西就不动：降级再升级不该拿旧文件盖掉新的。
  const twinRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-statedir-twin-'));
  const twinHome = path.join(twinRoot, '.dsh');
  fs.mkdirSync(twinHome, { recursive: true });
  const twinCtx = { profileContext: { name: 'web', home: twinHome, dir: path.join(twinHome, 'profiles', 'web') } };
  const twinLegacy = homeLib.legacyStateDirOf(twinHome);
  fs.mkdirSync(twinLegacy, { recursive: true });
  write(twinLegacy, 'settings.json', '{"webdav":{"url":"https://old.example"}}\n');
  write(twinHome, 'qtrans/settings.json', '{"webdav":{"url":"https://dav.example"}}\n');
  const kept = homeLib.contextOf(twinCtx);
  assert.match(fs.readFileSync(path.join(kept.stateDir, 'settings.json'), 'utf8'), /dav\.example/, '新的那份留在原地');
  assert.equal(fs.existsSync(twinLegacy), true, '有冲突时老目录原样留着');

  // 插件自己的目录不出去：文件组只按名字读 AGENTS.md 与 skills/。
  return state.capture({}, kept, ALL).then((doc) => {
    assert.equal(
      Object.keys(doc.facts).some((key) => key.indexOf('settings.json') !== -1),
      false,
      '设置不能被快照搬走'
    );
  });
}

function testPlan() {
  const base = { 'config:a': { v: 1 }, 'config:b': { v: 1 }, 'skill:gone.md': 'x' };
  const local = { 'config:a': { v: 1 }, 'config:b': { v: 2 }, 'skill:gone.md': 'x' };
  const remote = { 'config:a': { v: 9 }, 'config:b': { v: 1 }, 'skill:new.md': 'y' };
  const diff = planLib.compare(base, local, remote, {});
  const byKey = new Map(diff.rows.map((row) => [row.key, row.action]));
  assert.equal(byKey.get('config:a'), 'pull', '本机没动、中转站变了');
  assert.equal(byKey.get('config:b'), 'push', '中转站没动、本机变了');
  assert.equal(byKey.get('skill:gone.md'), 'pull', '中转站删了、本机没动过 → 跟着删');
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
  assert.equal(byKey.get('skill:old.md'), 'pull', '中转站删了，本机没动过 → 跟着删');
}

function testPlanSkipsDeclined() {
  const base = { 'config:c': { v: 1 } };
  const local = { 'config:c': { v: 2 } };
  const remote = { 'config:c': { v: 3 } };
  const diff = planLib.compare(base, local, remote, { 'config:c': 'entry-missing' });
  assert.deepEqual(diff.rows, [], '本机表示不了的事实不参与比较，也不反过来删中转站');
}

async function testMaterializeConfig() {
  const box = machine({ rows: [{ id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { model: 'old' } }] });
  const result = await materialize.materialize(box.ctx, box.where, {
    'config:agent-default-model': { name: '@deepseek-ai/dsh-agent-default-model', config: { model: 'new' } },
    'config:not-here': { name: 'x', config: { a: 1 } },
  });
  assert.deepEqual(result.applied, [{ key: 'config:agent-default-model' }]);
  assert.deepEqual(
    result.skipped.map((row) => ({ key: row.key, reason: row.reason })),
    [{ key: 'config:not-here', reason: 'entry-missing' }]
  );
  assert.deepEqual(box.rows[0].config, { model: 'new' }, '写回去的是值，由 configEditor 落盘');
}

async function testMaterializePlugin() {
  const box = machine({
    bundles: [
      { name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.78.1' },
      { name: 'same-one', installed: true, enabled: false, source: 'same-one@1.0.0' },
    ],
  });
  const result = await materialize.materialize(box.ctx, box.where, {
    'plugin:dsh-context': { spec: 'dsh-context@0.90.1', enabled: true },
    'plugin:same-one': { spec: 'same-one@1.0.0', enabled: true },
    'plugin:fresh': { spec: 'fresh@2.0.0', enabled: true },
  });
  assert.equal(result.applied.length, 3, '两个重装 + 一个只改开关');
  assert.deepEqual(box.calls.installs.map((call) => call.spec), ['fresh@2.0.0', 'dsh-context@0.90.1'].sort(), '装的是确切版本');
  assert.deepEqual(box.calls.installs[0].options, { saveExact: true, enabled: true });
  assert.deepEqual(box.calls.toggles, [{ id: 'entry:same-one', enabled: true }], '源码相同的只改开关');
}

async function testMaterializeFiles() {
  const box = machine({});
  const result = await materialize.materialize(box.ctx, box.where, { 'skills/new/SKILL.md': '# new\n' });
  assert.deepEqual(result.applied, [{ key: 'skills/new/SKILL.md' }]);
  assert.equal(fs.readFileSync(path.join(box.home, 'skills/new/SKILL.md'), 'utf8'), '# new\n');
}

async function testPathEscape() {
  const box = machine({});
  const result = await materialize.materialize(box.ctx, box.where, { 'skill:../escape.md': 'x' });
  assert.equal(result.failed.length, 1);
  assert.match(result.failed[0].error, /越界/);
  assert.equal(fs.existsSync(path.join(box.root, 'escape.md')), false);
  assert.equal(files.isFileKey('skills/a.md'), true);
  assert.equal(files.isFileKey('config:x'), false);
}

function testParse() {
  assert.throws(() => state.parse('{"format":"other","facts":{}}'), /格式不认识/);
  assert.throws(() => state.parse({ format: state.FORMAT }), /缺少 facts/);
  const doc = state.parse({ format: state.FORMAT, facts: { 'skill:a': 'b' } });
  assert.equal(doc.facts['skill:a'], 'b');
}

async function testFileGroupBudget() {
  const box = machine({});
  const chunk = 'x'.repeat(files.MAX_BYTES - 1024);
  for (let index = 0; index < 9; index += 1) write(box.home, 'skills/bulk-' + index + '/SKILL.md', chunk);
  const doc = await state.capture(box.ctx, box.where, { ...ALL, instructions: false });
  const captured = Object.keys(doc.facts).filter((key) => key.indexOf('skills/bulk-') === 0).length;
  assert.equal(captured, 8, '八份装满总量上限，第九份不再读');
  assert.ok(doc.skipped.some((row) => row.indexOf('总量上限') !== -1), '被挡住的原因要说出来');
}

async function testHugeFileIsSkipped() {
  const box = machine({});
  write(box.home, 'skills/big/SKILL.md', 'x'.repeat(files.MAX_BYTES + 1));
  const doc = await state.capture(box.ctx, box.where, ALL);
  assert.equal(Object.hasOwn(doc.facts, 'skills/big/SKILL.md'), false);
  assert.ok(doc.skipped.some((row) => row.indexOf('超过 1 MiB') !== -1));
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
  assert.deepEqual(webdav.parseMultistatus(plain), expected, '默认命名空间的 multistatus 一样要认');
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-secret-'));
  const config = { webdav: { passwordEnv: 'QTRANS_TEST_PASSWORD' } };
  process.env.QTRANS_TEST_PASSWORD = 'from-env';
  try {
    assert.equal(settingsLib.effective(config, root).webdav.password, 'from-env', '没有页面时用环境变量');
    credentials.write(root, 'stored');
    assert.equal(settingsLib.effective(config, root).webdav.password, 'stored', '本机凭据优先于环境变量');
    const redacted = settingsLib.redact(settingsLib.effective(config, root));
    assert.equal(redacted.webdav.password, '');
    assert.equal(redacted.webdav.hasPassword, true);
  } finally {
    delete process.env.QTRANS_TEST_PASSWORD;
  }
}

function testLegacyAdoptionRunsOnce() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-adopt-'));
  const home = path.join(root, '.dsh');
  fs.mkdirSync(home, { recursive: true });
  const ctx = { profileContext: { name: 'web', home, dir: path.join(home, 'profiles', 'web') } };
  const first = homeLib.contextOf(ctx);
  const legacy = homeLib.legacyStateDirOf(home);
  fs.mkdirSync(legacy, { recursive: true });
  write(legacy, 'settings.json', '{}\n');
  assert.equal(homeLib.contextOf(ctx).stateDir, first.stateDir);
  assert.equal(fs.existsSync(legacy), true, '进程内只探测一次，不再反复动老目录');
}

/** A settings file from an older version is read as this one, and stops carrying the old shape. */
function testLegacySettingsMigrate() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-legacy-settings-'));
  fs.writeFileSync(
    settingsLib.fileOf(root),
    JSON.stringify({
      webdav: { url: 'https://dav.example' },
      scope: { profile: true, instructions: true, presets: false, skills: true },
      include: { config: true, plugins: true, instructions: true, presets: false, skills: true },
      installAfterPull: true,
      keep: { perSlot: 3, total: 15 },
    })
  );

  const read = settingsLib.read(root);
  assert.equal(Object.hasOwn(read, 'scope'), false, 'scope 没有读者，迁掉');
  assert.equal(Object.hasOwn(read, 'installAfterPull'), false, '拉取已就地落地，开关没有意义');
  assert.equal(Object.hasOwn(read.include, 'presets'), false, 'presets 不再是同步组');
  assert.deepEqual(read.exclude.config, ['agent-preset-registry'], 'presets 关掉 → 预设条目留在家');
  assert.deepEqual(read.keep, { perSlot: 3, total: 15 }, '活着的值一个不动');
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsLib.fileOf(root), 'utf8')), read, '迁移写回文件，下次读到的就是新形状');

  const follows = settingsLib.migrate({ include: { presets: true } });
  assert.deepEqual(follows.include, {}, 'true 就是默认，不写进 exclude');
  assert.equal(follows.exclude, undefined, '没有要留在家里的条目');

  assert.deepEqual(
    settingsLib.migrate({ scope: { presets: false } }).exclude.config,
    ['agent-preset-registry'],
    '旧 scope 里的同一个开关同样认'
  );

  assert.equal(settingsLib.migrate({ webdav: { url: 'x' }, growsLater: 1 }).growsLater, 1, '不认识的键不猜着删');

  settingsLib.write(root, { include: { presets: false } });
  assert.equal(
    JSON.parse(fs.readFileSync(settingsLib.fileOf(root), 'utf8')).include.presets,
    undefined,
    '旧页面 POST 回来的旧键也不会被写回'
  );
}

/** A bundle this profile did not ship configures itself; its rows are not DSH facts. */
async function testThirdPartyEntryStaysHome() {
  const box = machine({
    rows: [
      { id: 'dsh-context', name: 'dsh-context', config: { defaultOverviewRange: 'today' } },
      { id: 'plugin-market', name: '@deepseek-ai/dsh-plugin-market', config: { indexes: ['https://example.test/index.json'] } },
      { id: 'grouped', name: 'cordis:group', config: { note: 'structural rows count as shipped' } },
    ],
  });

  const doc = await state.capture(box.ctx, box.where, ALL);
  assert.equal(Object.hasOwn(doc.facts, 'config:dsh-context'), false, '第三方插件的设置不进快照');
  assert.deepEqual(doc.entries.map((row) => row.id), ['plugin-market', 'grouped'], '页面也不给它开关');
  assert.ok(
    doc.skipped.some((row) => row.indexOf('dsh-context') >= 0 && row.indexOf('第三方') >= 0),
    '跳过要说出来，而不是悄悄消失'
  );
  assert.equal(Object.hasOwn(doc.facts, 'config:plugin-market'), true, '官方条目照旧');
  assert.equal(scope.isExternalEntry('dsh-context'), true);
  assert.equal(scope.isExternalEntry('@deepseek-ai/dsh-permission'), false);
  assert.equal(scope.isExternalEntry('cordis:group'), false);
  assert.equal(scope.isExternalEntry(''), false, '没有名字不算第三方');
}

/** A saved list of defaults grows once, and a removal after that stays removed. */
function testDefaultExclusionsGrowOnce() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-exclude-upgrade-'));
  write(root, 'settings.json', JSON.stringify({ exclude: { config: ['agent-default-model', 'ui-settings-account', 'ui-settings-general', 'llm-deepseek'] } }));

  const upgraded = settingsLib.read(root);
  assert.deepEqual(upgraded.exclude.config, settingsLib.DEFAULTS.exclude.config, '升级时补齐这一版新增的默认条目');
  assert.deepEqual(upgraded.upgraded, settingsLib.DEFAULTS.exclude.config, '账本记下这次写入的完整名单');

  settingsLib.write(root, { exclude: { config: ['agent-default-model'] } });
  assert.deepEqual(settingsLib.read(root).exclude.config, ['agent-default-model'], '删掉的条目不因为读一遍又回来');

  // 0.3.7 记的是版本号，不是名单：它等于当版默认，升级只补比它新的那一条。
  const tagged = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-exclude-tag-'));
  write(
    tagged,
    'settings.json',
    JSON.stringify({
      upgraded: ['exclude-defaults@5'],
      exclude: { config: ['agent-default-model', 'ui-settings-account', 'ui-settings-general', 'agent-preset-registry', 'llm-deepseek'] },
    })
  );
  const carried = settingsLib.read(tagged);
  assert.deepEqual(carried.exclude.config, settingsLib.DEFAULTS.exclude.config, '从版本号账本升级，补齐到当前名单');
  assert.equal(
    carried.exclude.config.filter((id) => id === 'agent-preset-registry').length,
    1,
    '已有的条目不重复'
  );

  const handwritten = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-exclude-hand-'));
  write(handwritten, 'settings.json', JSON.stringify({ exclude: { config: ['permission'] } }));
  assert.deepEqual(settingsLib.read(handwritten).exclude.config, ['permission'], '手写的名单不按默认补齐');

  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-exclude-fresh-'));
  write(fresh, 'settings.json', JSON.stringify({ webdav: { url: 'https://dav.example' } }));
  assert.equal(settingsLib.read(fresh).upgraded, undefined, '没保存过名单就不写账本');
  assert.deepEqual(settingsLib.effective({}, fresh).exclude.config, settingsLib.DEFAULTS.exclude.config, '默认名单照样生效');
}

async function testPluginToggleFailureSurfaces() {
  const box = machine({
    bundles: [{ name: 'same-one', installed: true, enabled: false, source: 'same-one@1.0.0' }],
  });
  // A refused toggle must become a reported failure, not a silent "applied".
  box.ctx.pluginManager.setPluginEnabled = async () => ({
    changed: true,
    application: 'failed',
    error: { code: 'nope', diagnostic: '被更高优先级的补丁压住了' },
  });
  const result = await materialize.materialize(box.ctx, box.where, {
    'plugin:same-one': { spec: 'same-one@1.0.0', enabled: true },
  });
  assert.deepEqual(result.applied, []);
  assert.equal(result.failed.length, 1);
  assert.match(result.failed[0].error, /更高优先级/);
}

/** The six numbers are clamped before they drive a timer a person never sees. */
function testAutoLimits() {
  assert.equal(settingsLib.DEFAULTS.auto.enabled, false, '自动保存默认关闭');
  assert.deepEqual(autoLib.limitsOf({ auto: {} }), {
    enabled: false,
    detectSeconds: 300,
    debounceSeconds: 600,
    intervalMinutes: 1440,
    retrySeconds: 600,
    retryMaxSeconds: 3600,
    timeoutSeconds: 120,
  }, '没填就是默认值，并且取每一档最省的一端');

  const wild = autoLib.limitsOf({ auto: { enabled: 'yes', detectSeconds: 0, debounceSeconds: 99999, intervalMinutes: -5, retrySeconds: 'x' } });
  assert.equal(wild.enabled, true);
  assert.equal(wild.detectSeconds, 5, '下限挡住手改出来的 0，否则一秒一次请求');
  assert.equal(wild.debounceSeconds, 600);
  assert.equal(wild.intervalMinutes, 0, '0 是合法值：关掉定时那一档');
  assert.equal(wild.retrySeconds, 600, '读不出数字就回到默认');
}

/** The fingerprint moves when DSH changes, and not when qtrans writes its own files. */
async function testAutoFingerprint() {
  const box = machine({
    rows: [{ id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { model: 'a' } }],
    bundles: [{ name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.91.0' }],
  });
  const first = await autoLib.fingerprint(box.ctx, box.where);
  assert.equal(await autoLib.fingerprint(box.ctx, box.where), first, '没动过就是同一个指纹');

  box.rows[0].config = { model: 'b' };
  const configChanged = await autoLib.fingerprint(box.ctx, box.where);
  assert.notEqual(configChanged, first, '配置条目变了');

  write(box.home, 'skills/demo/SKILL.md', '# demo again\n');
  const fileChanged = await autoLib.fingerprint(box.ctx, box.where);
  assert.notEqual(fileChanged, configChanged, '文件事实变了');

  box.bundles[0].enabled = false;
  const pluginChanged = await autoLib.fingerprint(box.ctx, box.where);
  assert.notEqual(pluginChanged, fileChanged, '插件开关变了');

  write(box.where.stateDir, 'base.json', '{}');
  assert.equal(await autoLib.fingerprint(box.ctx, box.where), pluginChanged, '自己的目录不进指纹，否则自己触发自己');
}

/** The loop is a clock: baseline first, one save per quiet period, backoff after a failure. */
async function testAutoLoop() {
  let now = 1000;
  let printed = 'a';
  let failing = false;
  const saves = [];
  const loop = autoLib.createLoop({
    // Every window is stated here: this test is about the clock, so it must not
    // move when the shipped defaults do.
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

/**
 * A change made before startup is not "already published".
 *
 * The fingerprint taken at boot is the state at boot: taking it as published is
 * what makes an edit from yesterday invisible until the daily comparison. The
 * boot debt is settled by one full comparison after the quiet period, so nothing
 * is uploaded when nothing is owed, and the edit is not lost when it is.
 */
async function testAutoBootPublishesWhatWasAlreadyChanged() {
  let now = 1000;
  let owed = 2;
  let inspected = 0;
  const saves = [];
  const make = () =>
    autoLib.createLoop({
      // Every window is stated: this test is about the clock.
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
  assert.deepEqual(saves, [], '先等静默期，装配噪声不算改动');

  now = 40000;
  await loop.tick();
  assert.deepEqual(saves, [40000], '静默期过、比对确实欠着才补传');
  assert.equal(inspected, 1);
  assert.match(loop.snapshot().note, /补传/);
  assert.equal(loop.snapshot().pending, false, '补传过就不再欠');

  now = 60000;
  await loop.tick();
  assert.deepEqual(saves, [40000], '补传只做一次');

  // A machine that owes nothing is left alone: the comparison answers, and no
  // request goes out.
  owed = 0;
  now = 100000;
  const quiet = make();
  await quiet.tick();
  now = 140000;
  await quiet.tick();
  assert.equal(saves.length, 1, '没有欠账就不写');
  assert.equal(quiet.snapshot().pending, false, '比对过就不再欠');

  // An unreachable relay answers nothing, which is not the same as "nothing owed".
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

/** An entry the settings keep at home is neither read nor compared. */
async function testExcludedEntryStaysHome() {
  const exclude = { config: ['agent-default-model'] };
  const box = machine({
    rows: [
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { model: 'a' } },
      { id: 'permission', name: '@deepseek-ai/dsh-permission', config: { preset: 'x' } },
    ],
  });

  const doc = await state.capture(box.ctx, box.where, ALL, exclude);
  assert.equal(Object.hasOwn(doc.facts, 'config:agent-default-model'), false, '这一条不读进来');
  assert.equal(Object.hasOwn(doc.facts, 'config:permission'), true, '其余照旧');
  assert.deepEqual(doc.entries.map((row) => row.id), ['agent-default-model', 'permission'], '页面仍然列得出来');

  const kept = scope.filter(
    { 'config:agent-default-model': { config: { model: 'a' } }, 'config:permission': { config: {} } },
    ALL,
    exclude
  );
  assert.deepEqual(Object.keys(kept.facts), ['config:permission']);
  assert.deepEqual(kept.dropped, [{ key: 'config:agent-default-model', why: '按设置不同步这一条' }]);

  assert.deepEqual(
    settingsLib.DEFAULTS.exclude.config,
    [
      'agent-default-model',
      'ui-settings-account',
      'ui-settings-general',
      'session-log-deepseek',
      'agent-preset-registry',
      'permission',
      'llm-deepseek',
    ],
    '默认把答"这台机器是什么"的条目留在家'
  );
  assert.deepEqual(scope.filter({ 'config:agent-default-model': {} }, ALL, {}).facts, { 'config:agent-default-model': {} }, '没列就不动');
}

/** A snapshot written before the key became a path still lands, and keeps its guards. */
function testLegacyFileKeysMigrate() {
  const doc = state.parse({
    format: state.FORMAT,
    facts: { 'instruction:AGENTS.md': 'a', 'skill:skills/x/SKILL.md': 'b', 'skill:../escape.md': 'c', 'config:a': {} },
  });
  assert.deepEqual(
    doc.facts,
    { 'AGENTS.md': 'a', 'skills/x/SKILL.md': 'b', 'skill:../escape.md': 'c', 'config:a': {} },
    '只有真的路径才改写，写不成的那种保持原样交给路径守卫'
  );
  assert.equal(scope.kindOf('AGENTS.md'), 'instruction');
  assert.equal(scope.kindOf('skills/x/SKILL.md'), 'skill');
  assert.equal(scope.kindOf('config:a'), 'config');
  assert.equal(files.isFileKey('AGENTS.md'), true);
  assert.equal(files.isFileKey('skills/x/SKILL.md'), true);
  assert.equal(files.relOf('instruction:AGENTS.md'), 'AGENTS.md', '旧键仍能落成同一个路径');
}

const tests = [
  testCaptureConfig,
  testCaptureMarketIndexes,
  testCapturePluginsAndFiles,
  testLocalSpecStaysHome,
  testScopeKeepsOnlyWhatTravels,
  testCaptureHonoursInclude,
  testCaptureWithoutServices,
  testCaptureThroughCordisContext,
  testStateDirLivesInHome,
  testPlan,
  testPlanConflictAndDeletion,
  testPlanSettlesPluginVersions,
  testPlanSkipsDeclined,
  testMaterializeConfig,
  testMaterializePlugin,
  testMaterializeFiles,
  testPathEscape,
  testParse,
  testFileGroupBudget,
  testHugeFileIsSkipped,
  testParseMultistatus,
  testSettingsGuards,
  testSettingsPasswordSources,
  testLegacyAdoptionRunsOnce,
  testLegacySettingsMigrate,
  testDefaultExclusionsGrowOnce,
  testThirdPartyEntryStaysHome,
  testPluginToggleFailureSurfaces,
  testAutoLimits,
  testAutoFingerprint,
  testAutoLoop,
  testAutoBootPublishesWhatWasAlreadyChanged,
  testExcludedEntryStaysHome,
  testLegacyFileKeysMigrate,
];

run(tests);
