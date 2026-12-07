'use strict';

/**
 * One machine's desktop profile becomes another machine's web profile: facts carry
 * no profile dimension, exact plugin versions are re-resolved here, the market index
 * sources land in the target's own entry, and a fact this machine cannot represent
 * is reported instead of deleting the relay's copy.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const homeLib = require('../lib/home.js');
const port = require('../lib/port.js');
const state = require('../lib/state.js');

const ALL = { config: true, plugins: true, instructions: true, presets: true, skills: true };
const SHA = 'a4e6c518c85876791612ec31b4816d25c0ccd6ae';
const PURGE = 'github:kingcharleslzy-ai/dsh-purge#' + SHA;
const INDEX_A = 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json';
const INDEX_B = 'https://kingcharleslzy-ai.github.io/dsh-purge/index.json';

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function write(home, rel, text) {
  const abs = path.join(home, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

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
    // Installing changes the inventory, which is what the next capture reads.
    async installBundle(spec, options) {
      calls.installs.push({ spec, options });
      let plugin = spec;
      let version = '';
      if (spec.startsWith('github:')) {
        plugin = 'dsh-purge-community';
        version = '0.3.0';
      } else {
        const at = spec.lastIndexOf('@');
        plugin = spec.slice(0, at);
        version = spec.slice(at + 1);
      }
      const enabled = Boolean(options && options.enabled);
      const existing = bundles.find((row) => row.name === plugin);
      if (existing) {
        existing.source = spec;
        existing.version = version;
        existing.installed = true;
        existing.enabled = enabled;
      } else {
        bundles.push({ name: plugin, version, installed: true, enabled, source: spec });
      }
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
  return {
    webdav: { url: davUrl, username: 'tester', passwordEnv: '', prefix: 'qtrans' },
    include: ALL,
  };
}

function startDav() {
  const store = new Map();
  const server = http.createServer((req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://host').pathname);
    if (req.method === 'MKCOL') {
      const created = !store.has(key);
      store.set(key, store.get(key) || null);
      res.writeHead(created ? 201 : 405).end();
      return;
    }
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        store.set(key, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(201).end();
      });
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (!store.has(key)) {
        res.writeHead(404).end();
        return;
      }
      const body = store.get(key) || '';
      res.writeHead(200, { 'content-length': Buffer.byteLength(body) });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    if (req.method === 'DELETE') {
      store.delete(key);
      res.writeHead(204).end();
      return;
    }
    res.writeHead(405).end();
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: 'http://127.0.0.1:' + server.address().port + '/dav',
        store,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function desktopMachine() {
  const box = machine('desktop', 'desktop', {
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
  write(box.home, 'AGENTS.md', '# desktop rules\n');
  write(box.home, 'skills/demo/SKILL.md', '# demo\n');
  return box;
}

function webMachine() {
  return machine('web', 'web', {
    rows: [
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: {} },
      { id: 'permission', name: '@deepseek-ai/dsh-permission', config: {} },
      // The bundle ships the row, so the entry exists with no override yet.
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
    assert.equal(pushed.facts, 8, '四条配置、两个插件、两个文件');

    const web = webMachine();
    const pulled = await port.pull(web.ctx, web.where, settings, {});

    assert.deepEqual(pulled.wrote.sort(), [
      'config:agent-default-model',
      'config:permission',
      'config:plugin-market',
      'instruction:AGENTS.md',
      'plugin:dsh-context',
      'plugin:dsh-purge-community',
      'skill:skills/demo/SKILL.md',
    ]);
    assert.deepEqual(pulled.skipped, [{ key: 'config:llm-pi-ai', reason: 'entry-missing' }], '本机没有这个条目就报出来');

    assert.deepEqual(rowOf(web, 'plugin-market').config.indexes, [INDEX_A, INDEX_B], '索引源落进本机自己的条目');
    assert.deepEqual(rowOf(web, 'permission').config, { defaultPreset: 'danger-full-access', approval: 'never' }, '权限配置同样搬运，由人审核');
    assert.deepEqual(rowOf(web, 'agent-default-model').config, { provider: 'ccats', model: 'deepseek-v4-pro' });

    assert.deepEqual(web.calls.installs.map((call) => call.spec), ['dsh-context@0.90.1', PURGE], '装的是记录里的确切版本与提交');
    assert.deepEqual(web.calls.installs.map((call) => call.options.saveExact), [true, true]);
    assert.equal(web.bundles.find((row) => row.name === 'dsh-context').version, '0.90.1', '0.78.1 被提到 0.90.1');

    assert.equal(fs.readFileSync(path.join(web.home, 'AGENTS.md'), 'utf8'), '# desktop rules\n');
    assert.equal(fs.readFileSync(path.join(web.home, 'skills/demo/SKILL.md'), 'utf8'), '# demo\n');

    const snapshot = JSON.parse(dav.store.get('/dav/qtrans/state.json'));
    assert.equal(snapshot.originProfile, 'desktop');
    assert.equal(port.keyOf(settings), 'qtrans/state.json', '快照路径里没有 profile 段');

    const recaptured = await state.capture(web.ctx, web.where, ALL);
    assert.equal(recaptured.originProfile, 'web');
    assert.deepEqual(recaptured.facts['config:plugin-market'].config.indexes, [INDEX_A, INDEX_B], '同一条事实现在由 web profile 表示');

    const status = await port.status(web.ctx, web.where, settings);
    assert.equal(status.diff.counts.push, 0);
    assert.equal(status.diff.counts.conflict, 0);
    assert.equal(status.diff.counts.same, 7, '七条已一致，被跳过的那条不再参与比较');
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
    const installs = web.calls.installs.length;

    const again = await port.pull(web.ctx, web.where, settings, {});
    assert.deepEqual(again.wrote, []);
    assert.deepEqual(again.removed, []);
    assert.equal(web.calls.installs.length, installs, '已经一致的插件不重装');
  } finally {
    await dav.close();
  }
}

const tests = [testDesktopToWeb, testSecondPullIsNoOp];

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
