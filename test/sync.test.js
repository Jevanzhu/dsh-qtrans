'use strict';

/**
 * End-to-end sync against a minimal WebDAV server: push, pull, conflicts, and
 * the facts a target machine cannot represent.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const homeLib = require('../lib/home.js');
const port = require('../lib/port.js');

const ALL = { config: true, plugins: true, instructions: true, presets: true, skills: true };

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function write(home, rel, text) {
  const abs = path.join(home, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

function machine(prefix, options) {
  const settings = options || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-sync-' + prefix + '-'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'profiles', 'desktop'), { recursive: true });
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
    // A successful install changes the inventory, which is what the next capture reads.
    async installBundle(spec, options) {
      calls.installs.push({ spec, options });
      const at = spec.lastIndexOf('@');
      const name = at > 0 ? spec.slice(0, at) : spec;
      const existing = bundles.find((row) => row.name === name);
      const enabled = Boolean(options && options.enabled);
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

function settingsOf(davUrl) {
  return {
    webdav: { url: davUrl, username: 'tester', passwordEnv: '', prefix: 'qtrans' },
    include: ALL,
  };
}

/** In-memory WebDAV: MKCOL, PUT, GET, HEAD, DELETE. */
function startDav() {
  const store = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://host');
    const key = decodeURIComponent(url.pathname);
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
      const address = server.address();
      resolve({
        url: 'http://127.0.0.1:' + address.port + '/dav',
        store,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

const ENTRY = { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model' };

async function testPushThenPull() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {
      rows: [{ ...ENTRY, config: { provider: 'ccats', model: 'deepseek-v4-pro' } }],
      bundles: [{ name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.90.1' }],
    });
    write(a.home, 'AGENTS.md', '# rules from A\n');
    write(a.home, 'skills/demo/SKILL.md', '# demo\n');
    const pushed = await port.push(a.ctx, a.where, settings, {});
    assert.equal(dav.store.has('/dav/qtrans/state.json'), true);
    const stored = JSON.parse(dav.store.get('/dav/qtrans/state.json'));
    assert.deepEqual(Object.keys(stored.facts).sort(), [
      'config:agent-default-model',
      'instruction:AGENTS.md',
      'plugin:dsh-context',
      'preset:.agent-presets/x/preset.yml',
      'skill:skills/demo/SKILL.md',
    ]);
    assert.equal(pushed.facts, 5);

    const b = machine('b', { rows: [{ ...ENTRY, config: {} }], bundles: [] });
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    const pulled = await port.pull(b.ctx, b.where, settings, {});

    assert.deepEqual(pulled.wrote.sort(), [
      'config:agent-default-model',
      'instruction:AGENTS.md',
      'plugin:dsh-context',
      'skill:skills/demo/SKILL.md',
    ].sort());
    assert.deepEqual(b.rows[0].config, { provider: 'ccats', model: 'deepseek-v4-pro' }, '配置由本机 configEditor 落盘');
    assert.deepEqual(b.calls.installs.map((call) => call.spec), ['dsh-context@0.90.1'], '装的是记录里的确切版本');
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# rules from A\n');
    assert.equal(fs.readFileSync(path.join(b.home, 'skills/demo/SKILL.md'), 'utf8'), '# demo\n');

    const status = await port.status(b.ctx, b.where, settings);
    assert.deepEqual(status.diff.counts, { same: 5, push: 0, pull: 0, conflict: 0 });
  } finally {
    await dav.close();
  }
}

async function testConflictStopsPull() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# from A\n');
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', {});
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    await port.pull(b.ctx, b.where, settings, {});

    write(b.home, 'AGENTS.md', '# from B\n');
    write(a.home, 'AGENTS.md', '# from A again\n');
    await port.push(a.ctx, a.where, settings, { force: true });

    await assert.rejects(() => port.pull(b.ctx, b.where, settings, {}), /两边都改过且不一样/);
    const forced = await port.pull(b.ctx, b.where, settings, { force: true });
    assert.deepEqual(forced.wrote, ['instruction:AGENTS.md']);
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from A again\n');
  } finally {
    await dav.close();
  }
}

async function testDeclinedFactStaysOut() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...ENTRY, config: { model: 'deepseek-v4-pro' } }] });
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', { rows: [] });
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(pulled.skipped, [{ key: 'config:agent-default-model', reason: 'entry-missing' }]);
    assert.equal(pulled.declined['config:agent-default-model'], 'entry-missing');

    const status = await port.status(b.ctx, b.where, settings);
    assert.equal(status.diff.counts.push, 0, '本机表示不了的事实不再反复要求上传');
    assert.equal(status.diff.counts.conflict, 0);
  } finally {
    await dav.close();
  }
}

async function testPushRefusesToClobber() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# from A\n');
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', {});
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    await port.pull(b.ctx, b.where, settings, {});

    // A moves the relay ahead; B has not seen that change yet.
    write(a.home, 'AGENTS.md', '# from A again\n');
    await port.push(a.ctx, a.where, settings, { force: true });

    await assert.rejects(() => port.push(b.ctx, b.where, settings, {}), /不能上传/);
    const forced = await port.push(b.ctx, b.where, settings, { force: true });
    assert.equal(forced.forced, true);
  } finally {
    await dav.close();
  }
}

async function testPullWithoutRemote() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const b = machine('b', {});
    await assert.rejects(() => port.pull(b.ctx, b.where, settings, {}), /还没有快照/);
  } finally {
    await dav.close();
  }
}

async function testUnconfigured() {
  const b = machine('b', {});
  const settings = { webdav: { url: '', username: '', passwordEnv: '', prefix: 'qtrans' }, include: ALL };
  await assert.rejects(() => port.push(b.ctx, b.where, settings, {}), /还没有配置 WebDAV 地址/);
  const status = await port.status(b.ctx, b.where, settings);
  assert.equal(status.diff, null, '中转站不可达时不得编造差异');
  assert.match(status.remoteError, /还没有配置 WebDAV 地址/);
}

async function testPing() {
  const dav = await startDav();
  try {
    const result = await port.ping(settingsOf(dav.url));
    assert.equal(result.read, 200);
    assert.equal(dav.store.has('/dav/qtrans/probe.json'), false, '探针用完要删掉');
  } finally {
    await dav.close();
  }
}

const tests = [
  testPushThenPull,
  testConflictStopsPull,
  testDeclinedFactStaysOut,
  testPushRefusesToClobber,
  testPullWithoutRemote,
  testUnconfigured,
  testPing,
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
