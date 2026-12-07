'use strict';

/**
 * Updating this plugin when it was installed from Git: what the saved spec parses
 * to, that no other plugin is touched, and what the Host is asked to install.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const update = require('../lib/update.js');

const SHA_OLD = 'a1'.repeat(20);
const SHA_NEW = 'b2'.repeat(20);
const SHA_SAME = 'c3'.repeat(20);

const PLUGIN = 'github:Jevanzhu/dsh-qtrans#' + SHA_OLD;
const SHORT = 'github:Jevanzhu/dsh-qtrans';
const PURGE = 'github:kingcharleslzy-ai/dsh-purge#' + SHA_OLD;

function machine(bundles, behaviour, installBehaviour) {
  const rows = bundles;
  const calls = { updates: [], installs: [] };
  const manager = {
    async listBundles() {
      return rows;
    },
    async installBundle(spec, options) {
      calls.installs.push({ spec, options });
      if (installBehaviour) return installBehaviour(spec, options);
      return { application: 'restart-required', restartReason: 'no-hmr' };
    },
    async updateBundle(name, version, options) {
      calls.updates.push({ name, version, options });
      if (behaviour) return behaviour(name, version, options);
      return { from: '2.0.0', to: version, step: 'install', result: { changed: true, application: 'applied' } };
    },
  };
  return { ctx: { pluginManager: manager }, calls };
}

function testParse() {
  assert.deepEqual(update.parse(PLUGIN), { repo: 'Jevanzhu/dsh-qtrans', commit: SHA_OLD, ref: '', path: '' });
  assert.deepEqual(update.parse(SHORT), { repo: 'Jevanzhu/dsh-qtrans', commit: '', ref: '', path: '' }, '只写仓库也算 Git 安装');
  assert.deepEqual(update.parse(SHORT + '#master'), { repo: 'Jevanzhu/dsh-qtrans', commit: '', ref: 'master', path: '' }, '分支不是提交');
  assert.deepEqual(update.parse('github:o/r#' + SHA_OLD + '&path:/pkg'), { repo: 'o/r', commit: SHA_OLD, ref: '', path: 'pkg' }, '子目录仓库仍要认 path');
  assert.deepEqual(update.parse(PURGE), { repo: 'kingcharleslzy-ai/dsh-purge', commit: SHA_OLD, ref: '', path: '' });
  assert.deepEqual(update.parse('https://github.com/o/r.git#' + SHA_OLD), { repo: 'o/r', commit: SHA_OLD, ref: '', path: '' });
  assert.equal(update.parse('dsh-context@0.90.1'), null, 'registry spec 不是 Git 提交');
  assert.deepEqual(update.parse('github:o/r'), { repo: 'o/r', commit: '', ref: '', path: '' }, '没有提交也认，只是未钉住');
  assert.equal(update.parse('github:o/r#' + SHA_OLD + '&path:/a&path:/b'), null, '两个目录没有单一来源');
  assert.equal(update.parse('github:o/r#' + SHA_OLD + '&tag:v1'), null, '只接受 path: 参数');
}

function testSpecOf() {
  assert.equal(update.specOf('o/r', SHA_NEW, 'plugin'), 'github:o/r#' + SHA_NEW + '&path:/plugin');
  assert.equal(update.specOf('o/r', SHA_NEW, ''), 'github:o/r#' + SHA_NEW);
}

async function testCheckFindsBehindAndCurrent() {
  const box = machine([
    { name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN, enabled: true },
    { name: 'dsh-purge-community', installed: true, version: '0.3.0', update: 'git', source: PURGE, enabled: true },
    { name: 'dsh-context', installed: true, version: '0.90.1', source: 'dsh-context@0.90.1', enabled: true },
  ]);
  const rows = await update.check(box.ctx, {
    head: async (repo) => (repo === 'Jevanzhu/dsh-qtrans' ? SHA_NEW : SHA_OLD),
    manifest: async (repo, commit, dir) => {
      assert.equal(repo, 'Jevanzhu/dsh-qtrans');
      assert.equal(commit, SHA_NEW);
      assert.equal(dir, '');
      return { name: 'dsh-qtrans', version: '2.1.0' };
    },
  });
  assert.equal(rows.length, 1, '只看本插件');
  assert.equal(rows[0].name, 'dsh-qtrans');
  assert.equal(rows[0].status, 'behind');
  assert.equal(rows[0].version, '2.1.0');
  assert.equal(rows[0].latest, SHA_NEW);
}

async function testIgnoresOtherPlugins() {
  const asked = [];
  const box = machine([
    { name: 'dsh-purge-community', installed: true, version: '1.7.26', update: 'git', source: PURGE, enabled: true },
    { name: 'dsh-context', installed: true, version: '0.90.1', source: 'dsh-context@0.90.1', enabled: true },
  ]);
  const rows = await update.check(box.ctx, {
    head: async (repo) => {
      asked.push(repo);
      return SHA_NEW;
    },
    manifest: async () => ({ name: 'dsh-qtrans', version: '9.9.9' }),
  });
  assert.deepEqual(rows, [], '别的插件一个都不查');
  assert.deepEqual(asked, [], '连请求都不发');
  const applied = await update.apply(box.ctx, rows);
  assert.deepEqual(applied, []);
  assert.equal(box.calls.updates.length + box.calls.installs.length, 0, '更不会去装');
}

async function testCheckReportsProblems() {
  const same = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN }]);
  const sameRows = await update.check(same.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.0.0' }),
  });
  assert.equal(sameRows[0].status, 'same-version', '同版本的新提交不能悄悄当成可更新');
  assert.match(sameRows[0].error, /版本号/);

  const renamed = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN }]);
  const renamedRows = await update.check(renamed.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'another-name', version: '2.1.0' }),
  });
  assert.equal(renamedRows[0].status, 'mismatch');

  const offline = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN }]);
  const offlineRows = await update.check(offline.ctx, {
    head: async () => {
      throw new Error('HTTP 403');
    },
  });
  assert.equal(offlineRows[0].status, 'unreachable');
  assert.match(offlineRows[0].error, /403/);
}

async function testApplyInstallsTheNewCommit() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN, enabled: true }]);
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  const applied = await update.apply(box.ctx, rows);
  assert.deepEqual(applied, [{ name: 'dsh-qtrans', ok: true, from: '2.0.0', to: '2.1.0', commit: SHA_NEW }]);
  assert.deepEqual(box.calls.updates.map((call) => call.name), ['dsh-qtrans']);
  assert.equal(box.calls.updates[0].version, '2.1.0');
  assert.equal(box.calls.updates[0].options.spec, 'github:Jevanzhu/dsh-qtrans#' + SHA_NEW, '钉住新提交');
}

async function testApplyReportsFailure() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN }], () => ({
    from: '2.0.0',
    to: '2.1.0',
    step: 'install',
    result: { changed: false, application: 'failed', error: { code: 'incompatible-version', diagnostic: '需要更新的 DSH' } },
  }));
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  const applied = await update.apply(box.ctx, rows);
  assert.equal(applied[0].ok, false);
  assert.match(applied[0].error, /需要更新的 DSH/);
}

async function testApplyWithoutHostUpdate() {
  const ctx = { pluginManager: { async listBundles() { return []; } } };
  await assert.rejects(() => update.apply(ctx, [{ status: 'behind', name: 'x' }]), /不支持插件更新/);
}

async function testNoGitSelf() {
  const box = machine([{ name: 'dsh-context', installed: true, version: '0.90.1', source: 'dsh-context@0.90.1' }]);
  const result = await update.update(box.ctx, { apply: true, head: async () => SHA_NEW });
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.applied, []);
}

async function testCheckOnlyDoesNotInstall() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN }]);
  const result = await update.update(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  assert.equal(result.rows[0].status, 'behind');
  assert.deepEqual(result.applied, [], '--check 不动任何东西');
  assert.equal(box.calls.updates.length, 0);
}

async function testUnpinnedIsChecked() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.1', source: SHORT, enabled: true }]);
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  assert.equal(rows.length, 1, '保存的 spec 没有提交，也要能被检查到');
  assert.equal(rows[0].status, 'behind');
  assert.equal(rows[0].pinned, false);
}

async function testUnpinnedSameVersionIsCurrent() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.1.0', source: SHORT }]);
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  assert.equal(rows[0].status, 'current', '版本没变就不折腾');
}

async function testUnpinnedOlderIsReported() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.1.0', source: SHORT }]);
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.0.0' }),
  });
  assert.equal(rows[0].status, 'older');
  assert.match(rows[0].error, /低于已装的/);
}

async function testUnpinnedApplyReinstallsPinned() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.1', source: SHORT, enabled: true }]);
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  const applied = await update.apply(box.ctx, rows);
  assert.deepEqual(applied, [{ name: 'dsh-qtrans', ok: true, from: '2.0.1', to: '2.1.0', commit: SHA_NEW, reinstalled: true }]);
  assert.equal(box.calls.installs.length, 1, '未钉提交走重装');
  assert.equal(box.calls.updates.length, 0);
  assert.equal(box.calls.installs[0].spec, 'github:Jevanzhu/dsh-qtrans#' + SHA_NEW, '装完就钉住新提交');
  assert.deepEqual(box.calls.installs[0].options, {
    saveExact: true,
    enabled: true,
    expected: { name: 'dsh-qtrans', version: '2.1.0' },
  });
}

async function testUnpinnedApplyReportsHotReload() {
  const box = machine(
    [{ name: 'dsh-qtrans', installed: true, version: '2.0.1', source: SHORT }],
    undefined,
    () => ({ application: 'failed', error: { code: 'already-installed' } })
  );
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  const applied = await update.apply(box.ctx, rows);
  assert.equal(applied[0].ok, false);
  assert.match(applied[0].error, /热重载/);
}

async function testPinnedStillUsesHostUpdate() {
  const box = machine([{ name: 'dsh-qtrans', installed: true, version: '2.0.0', update: 'git', source: PLUGIN, enabled: true }]);
  const rows = await update.check(box.ctx, {
    head: async () => SHA_NEW,
    manifest: async () => ({ name: 'dsh-qtrans', version: '2.1.0' }),
  });
  assert.equal(rows[0].pinned, true);
  await update.apply(box.ctx, rows);
  assert.equal(box.calls.updates.length, 1, '钉住的仍交给 updateBundle');
  assert.equal(box.calls.installs.length, 0);
}

async function testCommandWiring() {
  const mod = await import('../index.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'qtrans-update-cmd-'));
  fs.mkdirSync(path.join(home, 'profiles', 'desktop'), { recursive: true });
  let command = null;
  const ctx = {
    profileContext: { name: 'desktop', home, dir: path.join(home, 'profiles', 'desktop') },
    pluginManager: {
      async listBundles() {
        return [];
      },
    },
    commands: {
      register: (spec) => ((command = spec), () => {}),
    },
    effect: (fn) => fn(),
    get: (name) => ctx[name],
    logger: { warn: () => {} },
  };
  mod.apply(ctx, {});
  const answer = await command.handler({ rawInput: 'update --check' });
  assert.equal(answer.kind, 'success');
  assert.match(answer.text, /本插件不是从 Git 仓库安装的/);
  const help = await command.handler({ rawInput: 'help' });
  assert.match(help.text, /update/);
}

const tests = [
  testParse,
  testSpecOf,
  testCheckFindsBehindAndCurrent,
  testIgnoresOtherPlugins,
  testCheckReportsProblems,
  testApplyInstallsTheNewCommit,
  testApplyReportsFailure,
  testApplyWithoutHostUpdate,
  testNoGitSelf,
  testCheckOnlyDoesNotInstall,
  testUnpinnedIsChecked,
  testUnpinnedSameVersionIsCurrent,
  testUnpinnedOlderIsReported,
  testUnpinnedApplyReinstallsPinned,
  testUnpinnedApplyReportsHotReload,
  testPinnedStillUsesHostUpdate,
  testCommandWiring,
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
