'use strict';

/**
 * End-to-end sync against a minimal WebDAV server: push, pull, conflicts, and
 * the facts a target machine cannot represent.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const homeLib = require('../lib/home.js');
const port = require('../lib/port.js');
const { clone, run, startDav, write } = require('./support.js');

const ALL = { config: true, plugins: true, instructions: true, skills: true };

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
      'AGENTS.md',
      'config:agent-default-model',
      'plugin:dsh-context',
      'skills/demo/SKILL.md',
    ]);
    assert.equal(pushed.facts, 4);

    const b = machine('b', { rows: [{ ...ENTRY, config: {} }], bundles: [] });
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    const pulled = await port.pull(b.ctx, b.where, settings, {});

    assert.deepEqual(pulled.wrote.sort(), [
      'config:agent-default-model',
      'AGENTS.md',
      'plugin:dsh-context',
      'skills/demo/SKILL.md',
    ].sort());
    assert.deepEqual(b.rows[0].config, { provider: 'ccats', model: 'deepseek-v4-pro' }, '配置由本机 configEditor 落盘');
    assert.deepEqual(b.calls.installs.map((call) => call.spec), ['dsh-context@0.90.1'], '装的是记录里的确切版本');
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# rules from A\n');
    assert.equal(fs.readFileSync(path.join(b.home, 'skills/demo/SKILL.md'), 'utf8'), '# demo\n');

    const status = await port.status(b.ctx, b.where, settings);
    assert.deepEqual(status.diff.counts, { same: 4, push: 0, pull: 0, conflict: 0 });
  } finally {
    await dav.close();
  }
}

/**
 * A fact both sides changed is held, not put in the way of the others: the pull
 * lands everything else and says which one it left alone. `--force` still means
 * the relay wins outright.
 */
async function testConflictIsHeldOnPull() {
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

    const held = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(held.pending.map((row) => row.key), ['AGENTS.md'], '挂起而不是整次停下');
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from B\n', '本机那份留着');

    const forced = await port.pull(b.ctx, b.where, settings, { force: true });
    assert.deepEqual(forced.wrote, ['AGENTS.md']);
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from A again\n');
  } finally {
    await dav.close();
  }
}

/** The mirror image: an upload publishes everything it can and holds the rest. */
async function testHeldConflictDoesNotStopPush() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# base\n');
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', {});
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    await port.pull(b.ctx, b.where, settings, {});

    write(a.home, 'AGENTS.md', '# from A\n');
    await port.push(a.ctx, a.where, settings, {});
    write(b.home, 'AGENTS.md', '# from B\n');

    const pushed = await port.push(b.ctx, b.where, settings, {});
    assert.deepEqual(pushed.pending.map((row) => row.key), ['AGENTS.md'], '两边都改过的一条挂起，不挡上传');
    assert.match(dav.store.get('/dav/qtrans/state.json'), /# from A/, '中转站那条原样留着');
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from B\n', '本机那份也没被改');

    const status = await port.status(b.ctx, b.where, settings);
    assert.deepEqual(status.diff.counts, { same: 0, push: 1, pull: 0, conflict: 0 }, '挂着的一条下次仍显示为待上传');
  } finally {
    await dav.close();
  }
}

/**
 * Two machines on different versions of one plugin disagree, and the version
 * settles it: the newer one wins wherever it lives, without a person or a flag.
 */
async function testVersionSettlesAPluginDisagreement() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { bundles: [{ name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.90.0' }] });
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', { bundles: [] });
    await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(b.calls.installs.map((call) => call.spec), ['dsh-context@0.90.0']);

    a.bundles[0].source = 'dsh-context@0.92.0';
    await port.push(a.ctx, a.where, settings, {});
    b.bundles.push({ name: 'dsh-context', installed: true, enabled: true, source: 'dsh-context@0.91.0' });

    const pushed = await port.push(b.ctx, b.where, settings, {});
    assert.deepEqual(pushed.pending, [], '版本能判的分歧不该挂起');
    assert.deepEqual(pushed.resolved, [{ key: 'plugin:dsh-context', action: 'pull', note: '中转站的 0.92.0 比本机的 0.91.0 新' }]);
    assert.equal(
      JSON.parse(dav.store.get('/dav/qtrans/state.json')).facts['plugin:dsh-context'].spec,
      'dsh-context@0.92.0',
      '旧版本不能把中转站推回去'
    );

    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(pulled.wrote, ['plugin:dsh-context']);
    assert.deepEqual(b.calls.installs.map((call) => call.spec).slice(-1), ['dsh-context@0.92.0']);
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
    assert.deepEqual(
      pulled.skipped.map((row) => ({ key: row.key, reason: row.reason })),
      [{ key: 'config:agent-default-model', reason: 'entry-missing' }]
    );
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

/** Archive names carry milliseconds, so two pushes a moment apart are two archives. */
function tick(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

async function testPushWritesArchive() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# archived\n');
    const pushed = await port.push(a.ctx, a.where, settings, {});

    assert.match(pushed.archive, /^\d{8}T\d{9}Z__[^_]+__desktop__push\.json$/, '档名：时间__设备__profile__种类');
    const file = '/dav/qtrans/archive/' + pushed.archive;
    assert.equal(dav.store.has(file), true, '每次上传都留一份');
    assert.equal(JSON.parse(dav.store.get(file)).facts['AGENTS.md'], '# archived\n', '档里就是这次上传的事实');

    const listed = await port.archives(settings);
    assert.equal(listed.rows.length, 1);
    assert.equal(listed.rows[0].name, pushed.archive);
    assert.equal(listed.rows[0].kind, 'push');
    assert.equal(listed.rows[0].profile, 'desktop');
    assert.ok(listed.rows[0].bytes > 0, 'PROPFIND 顺带给出体积');
    assert.deepEqual(listed.keep, { perSlot: 5, total: 30 }, '默认每档位 5 份，共 30 份');
  } finally {
    await dav.close();
  }
}

async function testArchivePruneKeepsTheQuota() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    settings.keep = { perSlot: 2, total: 5 };
    const a = machine('a', {});
    const made = [];
    for (let round = 0; round < 4; round += 1) {
      write(a.home, 'AGENTS.md', '# round ' + round + '\n');
      made.push((await port.push(a.ctx, a.where, settings, {})).archive);
      await tick(5);
    }

    const listed = await port.archives(settings);
    assert.deepEqual(listed.rows.map((row) => row.name), [made[3], made[2]], '每个档位只留最新的两份');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + made[0]), false, '最老的两份被删掉');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + made[1]), false);
    assert.equal(JSON.parse(dav.store.get('/dav/qtrans/archive/' + made[3])).facts['AGENTS.md'], '# round 3\n');
  } finally {
    await dav.close();
  }
}

async function testArchiveOffWritesNothing() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    settings.keep = { perSlot: 0, total: 0 };
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# no archive\n');
    const pushed = await port.push(a.ctx, a.where, settings, {});

    assert.equal(pushed.archive, '');
    assert.deepEqual(await port.archives(settings), { prefix: 'qtrans', keep: { perSlot: 0, total: 0 }, rows: [] }, '关掉就是一份都不写');
    assert.equal(dav.store.has('/dav/qtrans/state.json'), true, '关掉存档不影响正常上传');
  } finally {
    await dav.close();
  }
}

async function testRestoreArchive() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...ENTRY, config: { model: 'v1' } }] });
    write(a.home, 'AGENTS.md', '# v1\n');
    const first = await port.push(a.ctx, a.where, settings, {});
    await tick(5);

    // Move the relay on, so the archive is not simply the newest state.
    a.rows[0].config = { model: 'v2' };
    write(a.home, 'AGENTS.md', '# v2\n');
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', {
      rows: [
        { ...ENTRY, config: { model: 'v2' } },
        { id: 'b-only', name: '@deepseek-ai/dsh-b-only', config: { a: 1 } },
      ],
    });
    write(b.home, 'skills/b-only/SKILL.md', '# b only\n');
    await port.pull(b.ctx, b.where, settings, {});
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# v2\n');

    const back = await port.pull(b.ctx, b.where, settings, { archive: first.archive });
    assert.equal(back.restored, true);
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# v1\n', '文件回到档里那一版');
    assert.deepEqual(b.rows[0].config, { model: 'v1' }, '配置整条换成档里的值');
    assert.deepEqual(back.removed, ['skills/b-only/SKILL.md'], '档里没有的文件被删掉');
    assert.deepEqual(back.kept, ['config:b-only'], '配置事实删不掉，留着并报出来');

    assert.match(back.safety, /__pre-restore\.json$/, '恢复前先留一份');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + back.safety), true, '恢复错了还能回来');
    assert.equal(JSON.parse(dav.store.get('/dav/qtrans/archive/' + back.safety)).facts['AGENTS.md'], '# v2\n');

    const status = await port.status(b.ctx, b.where, settings);
    assert.equal(status.diff.counts.conflict, 0, '基准跟着换成该档，恢复本身不算冲突');
    assert.equal(status.diff.counts.pull, 2, '配置与指令落后于中转站，等着下次上传');

    await assert.rejects(() => port.pull(b.ctx, b.where, settings, { archive: '../state.json' }), /存档名不认识/);
  } finally {
    await dav.close();
  }
}


/**
 * A fact this machine cannot write is not a fact both sides agreed on. Recording it
 * as synced would read as a local deletion and let one plain push erase the relay's
 * copy — the failure mode this whole suite exists to keep out.
 */
/** A picked archive can be deleted; the live snapshot and the others stay. */
async function testDeleteArchive() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# one\n');
    const first = await port.push(a.ctx, a.where, settings, {});
    await tick(5);
    write(a.home, 'AGENTS.md', '# two\n');
    const second = await port.push(a.ctx, a.where, settings, {});

    const result = await port.removeArchive(settings, first.archive);
    assert.equal(result.removed, first.archive);
    assert.deepEqual(result.rows.map((row) => row.name), [second.archive], '删掉的从列表里消失，别的还在');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + first.archive), false, '中转站上真的没了');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + second.archive), true);
    assert.equal(dav.store.has('/dav/qtrans/state.json'), true, '当前版本不是存档，不受影响');

    await assert.rejects(() => port.removeArchive(settings, '../state.json'), /存档名不认识/, '只删自己写过的名字');
    assert.equal(dav.store.has('/dav/qtrans/state.json'), true, '乱写的名字删不动当前版本');
    await assert.rejects(() => port.removeArchive(settings, first.archive), /没有了/, '再删一次要说清楚它已经不在了');
  } finally {
    await dav.close();
  }
}
async function testFailedFactNeverReachesTheBaseline() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    dav.store.set('/dav/qtrans/state.json', JSON.stringify({
      format: 'dsh-qtrans/state@1',
      createdAt: new Date().toISOString(),
      machine: 'OTHER',
      platform: 'linux',
      dsh: '1.0.0',
      originProfile: 'desktop',
      skipped: [],
      facts: {
        'AGENTS.md': '# relay\n',
        'preset:.agent-presets/x/preset.yml': 'id: x\n',
        'skill:../escape.md': 'precious',
      },
    }));

    const b = machine('b', {});
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(pulled.failed.map((row) => row.key), ['skill:../escape.md'], '写不下去的事实报出来');
    assert.deepEqual(pulled.wrote, ['AGENTS.md'], '能写的照样写成');
    assert.equal(fs.existsSync(path.join(b.root, 'escape.md')), false, '越界路径没有被写到 home 外面');

    const base = JSON.parse(fs.readFileSync(path.join(b.where.stateDir, 'base.json'), 'utf8'));
    assert.equal(Object.hasOwn(base.facts, 'skill:../escape.md'), false, '没写成的事实不算同步过');

    // 未加 --force 的上传不能把它从中转站删掉。
    await assert.rejects(() => port.push(b.ctx, b.where, settings, {}), /中转站有本机没见过的改动/);
    assert.equal(JSON.parse(dav.store.get('/dav/qtrans/state.json')).facts['skill:../escape.md'], 'precious');

    // 再拉一次仍然重试同一条，而不是悄悄当成已处理。
    const again = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(again.failed.map((row) => row.key), ['skill:../escape.md']);
  } finally {
    await dav.close();
  }
}

/** A declined fact the relay has dropped must not stay declined on this machine. */
async function testPushClearsDeclinedFactsTheRelayDropped() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', { rows: [{ ...ENTRY, config: { model: 'v1' } }] });
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', { rows: [] });
    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.equal(pulled.declined['config:agent-default-model'], 'entry-missing');

    // A 把这套配置撤掉：中转站上已经没有这条事实。
    a.rows[0].config = {};
    await port.push(a.ctx, a.where, settings, {});
    assert.equal(Object.hasOwn(JSON.parse(dav.store.get('/dav/qtrans/state.json')).facts, 'config:agent-default-model'), false);

    await port.push(b.ctx, b.where, settings, {});
    const base = JSON.parse(fs.readFileSync(path.join(b.where.stateDir, 'base.json'), 'utf8'));
    assert.equal(Object.hasOwn(base.declined, 'config:agent-default-model'), false, '中转站不再持有的事实不该永远挂在 declined 上');
  } finally {
    await dav.close();
  }
}

/** Keep at 0 means no archive at all, including the copy a restore would keep. */
async function testRestoreWithArchivingOff() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# one\n');
    const first = await port.push(a.ctx, a.where, settings, {});

    settings.keep = { perSlot: 0, total: 0 };
    const back = await port.pull(a.ctx, a.where, settings, { archive: first.archive });
    assert.equal(back.restored, true);
    assert.equal(back.safety, '', '存档关掉就不写恢复前那份');
    assert.ok(back.warnings.some((row) => row.indexOf('存档已关闭') !== -1), '关掉存档要说明没有退路');
  } finally {
    await dav.close();
  }
}

/** The safety copy answers to the same quota as every other archive. */
async function testRestorePrunesToTheQuota() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    settings.keep = { perSlot: 5, total: 2 };
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# one\n');
    const first = await port.push(a.ctx, a.where, settings, {});
    await tick(5);
    write(a.home, 'AGENTS.md', '# two\n');
    await port.push(a.ctx, a.where, settings, {});

    const back = await port.pull(a.ctx, a.where, settings, { archive: first.archive });
    assert.match(back.safety, /__pre-restore\.json$/, '留了恢复前的档');
    const listed = await port.archives(settings);
    assert.equal(listed.rows.length, 2, '恢复之后按配额剪到两份');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + back.safety), true, '恢复前的档是最新的那份');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + first.archive), false, '最老的档被剪掉');
  } finally {
    await dav.close();
  }
}

/** A cancelled command must stop waiting on the relay, not finish in the background. */
async function testAbortSignalReachesTheRelay() {
  const http = await import('node:http');
  const server = http.createServer(() => {});
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const settings = {
      webdav: { url: 'http://127.0.0.1:' + server.address().port + '/dav', username: '', passwordEnv: '', prefix: 'qtrans' },
      include: ALL,
    };
    const b = machine('b', {});
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    await assert.rejects(() => port.pull(b.ctx, b.where, settings, { signal: controller.signal }));
    assert.equal(controller.signal.aborted, true);
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
}

/**
 * A pull is not stopped by a clean local change. It takes only what the relay
 * moved, leaves this machine's own edit alone, and names it — the edit still
 * comes back as an upload next time, so nothing is silently dropped.
 */
async function testPullKeepsLocalChanges() {
  const dav = await startDav();
  try {
    const settings = settingsOf(dav.url);
    const a = machine('a', {});
    write(a.home, 'AGENTS.md', '# shared\n');
    write(a.home, 'skills/demo/SKILL.md', '# demo v1\n');
    await port.push(a.ctx, a.where, settings, {});

    const b = machine('b', {});
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    await port.pull(b.ctx, b.where, settings, {});

    // Two machines, two files: neither row is a conflict.
    write(b.home, 'AGENTS.md', '# from B\n');
    write(a.home, 'skills/demo/SKILL.md', '# demo v2\n');
    await port.push(a.ctx, a.where, settings, {});

    const pulled = await port.pull(b.ctx, b.where, settings, {});
    assert.deepEqual(pulled.wrote, ['skills/demo/SKILL.md'], '中转站动过的那条照常落地');
    assert.deepEqual(pulled.unsent.map((row) => row.key), ['AGENTS.md'], '本机那条报出来，不是拦下来');
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from B\n', '本机的改动原样留着');

    const status = await port.status(b.ctx, b.where, settings);
    assert.deepEqual(status.diff.counts, { same: 1, push: 1, pull: 0, conflict: 0 }, '下一次仍欠一次上传');

    const forced = await port.pull(b.ctx, b.where, settings, { force: true });
    assert.deepEqual(forced.unsent, [], '强制拉取摊开之后没有剩下的');
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# shared\n', '--force 才让中转站盖掉本机');
  } finally {
    await dav.close();
  }
}

/**
 * An entry the settings keep at home does not travel — and a push from that
 * machine does not erase the relay's copy for the machine that still wants it.
 */
async function testExcludedEntryDoesNotTravel() {
  const dav = await startDav();
  try {
    const held = Object.assign({}, settingsOf(dav.url), { exclude: { config: ['agent-default-model'] } });
    const a = machine('a', { rows: [{ ...ENTRY, config: { provider: 'ccats', model: 'a' } }] });
    const pushed = await port.push(a.ctx, a.where, held, {});
    assert.equal(pushed.facts, 0, '这一条不上传');
    assert.deepEqual(Object.keys(JSON.parse(dav.store.get('/dav/qtrans/state.json')).facts), []);

    // B shares it, so its value lands on the relay.
    const open = settingsOf(dav.url);
    const b = machine('b', { rows: [{ ...ENTRY, config: { provider: 'ccats', model: 'b' } }] });
    await port.push(b.ctx, b.where, open, {});
    const relay = () => JSON.parse(dav.store.get('/dav/qtrans/state.json')).facts['config:agent-default-model'];
    assert.equal(relay().config.model, 'b');

    // A pushes again: keeping this one to itself must not delete it for B.
    await port.push(a.ctx, a.where, held, {});
    assert.equal(relay().config.model, 'b', '不分享不等于替别人删掉');

    const status = await port.status(a.ctx, a.where, held, {});
    assert.deepEqual(status.diff.counts, { same: 0, push: 0, pull: 0, conflict: 0 }, '不比较就不报差异');
    assert.deepEqual(a.rows[0].config, { provider: 'ccats', model: 'a' }, '本机这份没被动过');
    assert.deepEqual(status.local.entries.map((row) => row.id), ['agent-default-model'], '页面仍列得出它');

    // A pull leaves it alone too, and does not record the relay's value.
    await port.pull(a.ctx, a.where, held, {});
    assert.deepEqual(a.rows[0].config, { provider: 'ccats', model: 'a' });
  } finally {
    await dav.close();
  }
}

const tests = [
  testPushThenPull,
  testConflictIsHeldOnPull,
  testPullKeepsLocalChanges,
  testExcludedEntryDoesNotTravel,
  testHeldConflictDoesNotStopPush,
  testVersionSettlesAPluginDisagreement,
  testDeclinedFactStaysOut,
  testPushRefusesToClobber,
  testPullWithoutRemote,
  testUnconfigured,
  testPing,
  testPushWritesArchive,
  testArchivePruneKeepsTheQuota,
  testArchiveOffWritesNothing,
  testRestoreArchive,
  testDeleteArchive,
  testFailedFactNeverReachesTheBaseline,
  testPushClearsDeclinedFactsTheRelayDropped,
  testRestoreWithArchivingOff,
  testRestorePrunesToTheQuota,
  testAbortSignalReachesTheRelay,
];

run(tests);
