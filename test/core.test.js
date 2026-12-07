'use strict';

/**
 * Facts, three-way comparison, and filling them in — no network, no DSH host.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const files = require('../lib/files.js');
const homeLib = require('../lib/home.js');
const materialize = require('../lib/materialize.js');
const planLib = require('../lib/plan.js');
const state = require('../lib/state.js');

const ALL = { config: true, plugins: true, instructions: true, presets: true, skills: true };

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function write(home, rel, text) {
  const abs = path.join(home, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

function machine(options) {
  const settings = options || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-core-'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'profiles', 'desktop'), { recursive: true });
  write(home, 'AGENTS.md', '# rules\n');
  write(home, 'skills/demo/SKILL.md', '# demo\n');
  write(home, '.agent-presets/x/preset.yml', 'id: x\n');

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
  assert.equal(doc.facts['instruction:AGENTS.md'], '# rules\n');
  assert.equal(doc.facts['skill:skills/demo/SKILL.md'], '# demo\n');
  assert.equal(doc.facts['preset:.agent-presets/x/preset.yml'], 'id: x\n');
}

async function testCaptureHonoursInclude() {
  const box = machine({});
  const doc = await state.capture(box.ctx, box.where, { config: false, plugins: false, instructions: true, presets: false, skills: false });
  assert.deepEqual(Object.keys(doc.facts), ['instruction:AGENTS.md']);
}

async function testCaptureWithoutServices() {
  const box = machine({});
  const doc = await state.capture({}, box.where, ALL);
  const kinds = doc.facts ? Object.keys(doc.facts) : [];
  assert.equal(kinds.some((key) => key.indexOf('config:') === 0 || key.indexOf('plugin:') === 0), false, '缺服务时不能凭空宣布没有配置');
  assert.equal(doc.skipped.length, 2, '两个缺掉的服务各自报一行');
  assert.equal(kinds.length, 3, '文件那一半不依赖 Host 服务');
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
  assert.deepEqual(result.skipped, [{ key: 'config:not-here', reason: 'entry-missing' }]);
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
  const result = await materialize.materialize(box.ctx, box.where, { 'skill:skills/new/SKILL.md': '# new\n' });
  assert.deepEqual(result.applied, [{ key: 'skill:skills/new/SKILL.md' }]);
  assert.equal(fs.readFileSync(path.join(box.home, 'skills/new/SKILL.md'), 'utf8'), '# new\n');
}

async function testPathEscape() {
  const box = machine({});
  const result = await materialize.materialize(box.ctx, box.where, { 'skill:../escape.md': 'x' });
  assert.equal(result.failed.length, 1);
  assert.match(result.failed[0].error, /越界/);
  assert.equal(fs.existsSync(path.join(box.root, 'escape.md')), false);
  assert.equal(files.isFileKey('skill:skills/a.md'), true);
  assert.equal(files.isFileKey('config:x'), false);
}

function testParse() {
  assert.throws(() => state.parse('{"format":"other","facts":{}}'), /格式不认识/);
  assert.throws(() => state.parse({ format: state.FORMAT }), /缺少 facts/);
  const doc = state.parse({ format: state.FORMAT, facts: { 'skill:a': 'b' } });
  assert.equal(doc.facts['skill:a'], 'b');
}

const tests = [
  testCaptureConfig,
  testCaptureMarketIndexes,
  testCapturePluginsAndFiles,
  testCaptureHonoursInclude,
  testCaptureWithoutServices,
  testPlan,
  testPlanConflictAndDeletion,
  testPlanSkipsDeclined,
  testMaterializeConfig,
  testMaterializePlugin,
  testMaterializeFiles,
  testPathEscape,
  testParse,
];

(async () => {
  let failed = 0;
  for (const test of tests) {
    try {
      await test();
      console.log('ok   ' + test.name);
    } catch (error) {
      failed += 1;
      console.error('FAIL ' + test.name);
      console.error(error && error.stack ? error.stack : error);
    }
  }
  console.log(failed === 0 ? tests.length + ' 项通过' : failed + ' 项失败');
  if (failed > 0) process.exitCode = 1;
})();
