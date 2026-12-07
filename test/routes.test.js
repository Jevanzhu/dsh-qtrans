'use strict';

/**
 * The browser contract: mounted routes, settings round-trip, and a sync driven
 * through HTTP the way the settings page drives it.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const homeLib = require('../lib/home.js');
const { PREFIX, registerRoutes } = require('../lib/routes.js');

function write(home, rel, text) {
  const abs = path.join(home, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

function machine(prefix, options) {
  const settings = options || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-routes-' + prefix + '-'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'profiles', 'desktop'), { recursive: true });
  write(home, 'AGENTS.md', settings.agents || '# rules\n');

  const routes = new Map();
  const ctx = {
    profileContext: { name: 'desktop', home, dir: path.join(home, 'profiles', 'desktop') },
    connection: {
      fetch: {
        register: (spec) => {
          routes.set(spec.path, spec);
          return () => routes.delete(spec.path);
        },
      },
    },
    effect: (fn) => fn(),
    get: (name) => ctx[name],
    logger: { warn: () => {} },
  };
  registerRoutes(ctx, {});
  return { root, home, ctx, routes };
}

function call(target, suffix, init) {
  const spec = target.routes.get(PREFIX + suffix);
  assert.ok(spec, 'route not mounted: ' + suffix);
  return spec.fetch(new Request('http://host' + PREFIX + suffix, init));
}

async function json(response) {
  return JSON.parse(await response.text());
}

function settingsBody(values) {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values) };
}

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
      resolve({
        url: 'http://127.0.0.1:' + server.address().port + '/dav',
        store,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

async function testMountsEveryRoute() {
  const target = machine('mount');
  assert.deepEqual([...target.routes.keys()].sort(), [
    '/api/qtrans/ping',
    '/api/qtrans/pull',
    '/api/qtrans/push',
    '/api/qtrans/settings',
    '/api/qtrans/status',
    '/api/qtrans/update',
  ]);
}

async function testSettingsRoundTrip() {
  const target = machine('settings');
  const before = await json(await call(target, '/settings', { method: 'GET' }));
  assert.equal(before.ok, true);
  assert.equal(before.settings.webdav.passwordEnv, '', '默认不替用户指定密码变量名');
  assert.equal(before.settings.include.config, true);
  assert.equal(before.meta.profile, 'desktop');

  const saved = await json(
    await call(
      target,
      '/settings',
      settingsBody({ webdav: { url: 'https://dav.example/dav', username: 'me', prefix: 'sync' }, include: { skills: false, plugins: false } })
    )
  );
  assert.equal(saved.settings.webdav.url, 'https://dav.example/dav');
  assert.equal(saved.settings.include.skills, false, '关掉的组要持久化');
  assert.equal(saved.settings.include.instructions, true, '没提的组保持默认');

  const after = await json(await call(target, '/settings', { method: 'GET' }));
  assert.deepEqual(after.settings, saved.settings);
}

async function testStatusUnconfigured() {
  const target = machine('none');
  const status = await json(await call(target, '/status', { method: 'GET' }));
  assert.equal(status.ok, true);
  assert.equal(status.diff, null, '中转站不可达时不得编造差异');
  assert.match(status.remoteError, /还没有配置 WebDAV 地址/);
  const pinged = await json(await call(target, '/ping', { method: 'POST' }));
  assert.equal(pinged.ok, false);
}

async function testPushAndPullOverHttp() {
  const dav = await startDav();
  try {
    const a = machine('a', { agents: '# from A\n' });
    await call(a, '/settings', settingsBody({ webdav: { url: dav.url, prefix: 'qtrans' } }));
    const pushed = await json(await call(a, '/push', settingsBody({})));
    assert.equal(pushed.ok, true);
    assert.equal(pushed.facts, 1);

    const b = machine('b');
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    await call(b, '/settings', settingsBody({ webdav: { url: dav.url, prefix: 'qtrans' } }));
    const before = await json(await call(b, '/status', { method: 'GET' }));
    assert.equal(before.diff.counts.pull, 1);

    const pulled = await json(await call(b, '/pull', settingsBody({})));
    assert.deepEqual(pulled.wrote, ['instruction:AGENTS.md']);
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from A\n');

    const after = await json(await call(b, '/status', { method: 'GET' }));
    assert.equal(after.diff.counts.pull, 0);
    assert.equal(after.diff.counts.conflict, 0);
  } finally {
    await dav.close();
  }
}

async function testConflictSurfacesAsError() {
  const dav = await startDav();
  try {
    const a = machine('a', { agents: '# from A\n' });
    await call(a, '/settings', settingsBody({ webdav: { url: dav.url, prefix: 'qtrans' } }));
    await call(a, '/push', settingsBody({}));

    const b = machine('b');
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    await call(b, '/settings', settingsBody({ webdav: { url: dav.url, prefix: 'qtrans' } }));
    await call(b, '/pull', settingsBody({}));

    write(b.home, 'AGENTS.md', '# from B\n');
    write(a.home, 'AGENTS.md', '# from A again\n');
    await call(a, '/push', settingsBody({ force: true }));

    const refused = await json(await call(b, '/pull', settingsBody({})));
    assert.equal(refused.ok, false);
    assert.match(refused.error, /两边都改过且不一样|不能拉取/);
  } finally {
    await dav.close();
  }
}

async function testWithoutCarrier() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-routes-bare-'));
  const warnings = [];
  const ctx = {
    profileContext: { name: 'desktop', home: root, dir: path.join(root, 'profiles', 'desktop') },
    effect: (fn) => fn(),
    logger: { warn: (line) => warnings.push(line) },
  };
  registerRoutes(ctx, {});
  assert.equal(warnings.length, 1, '没有 connection 时只警告，不抛');
  assert.match(warnings[0], /connection/);
}

async function testUpdateWithoutManager() {
  const target = machine('bare-update');
  const answer = await json(await call(target, '/update', settingsBody({ apply: false })));
  assert.equal(answer.ok, false);
  assert.match(answer.error, /pluginManager/);
}

async function testPluginAppliesBothHalves() {
  const mod = await import('../index.mjs');
  assert.equal(mod.name, 'dsh-qtrans');
  assert.deepEqual([...mod.inject].sort(), ['commands', 'connection']);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-routes-plugin-'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'profiles', 'desktop'), { recursive: true });
  const routes = new Map();
  let command = null;
  const ctx = {
    profileContext: { name: 'desktop', home, dir: path.join(home, 'profiles', 'desktop') },
    connection: { fetch: { register: (spec) => (routes.set(spec.path, spec), () => {}) } },
    commands: { register: (spec) => ((command = spec), () => {}) },
    effect: (fn) => fn(),
    get: (name) => ctx[name],
    logger: { warn: () => {} },
  };
  mod.apply(ctx, {});
  assert.equal(routes.size, 6, '两个半边都要装起来');
  assert.equal(command.name, 'qtrans');
}

const tests = [
  testMountsEveryRoute,
  testPluginAppliesBothHalves,
  testSettingsRoundTrip,
  testStatusUnconfigured,
  testPushAndPullOverHttp,
  testConflictSurfacesAsError,
  testWithoutCarrier,
  testUpdateWithoutManager,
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
