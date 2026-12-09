'use strict';

/**
 * The browser contract: mounted routes, settings round-trip, and a sync driven
 * through HTTP the way the settings page drives it.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const homeLib = require('../lib/home.js');
const { PREFIX, registerRoutes } = require('../lib/routes.js');
const settingsLib = require('../lib/settings.js');
const { run, startDav, write } = require('./support.js');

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

async function testMountsEveryRoute() {
  const target = machine('mount');
  assert.deepEqual([...target.routes.keys()].sort(), [
    '/api/qtrans/archives',
    '/api/qtrans/archives/remove',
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
  const store = homeLib.contextOf(target.ctx).stateDir;
  const before = await json(await call(target, '/settings', { method: 'GET' }));
  assert.equal(before.ok, true);
  assert.equal(before.settings.webdav.password, '', '页面拿不到密码');
  assert.equal(before.settings.webdav.hasPassword, false, '默认没有密码');
  assert.equal(before.settings.include.config, true);
  assert.equal(before.meta.profile, 'desktop');
  assert.equal(before.meta.version, require('../package.json').version, '页面拿得到装的是哪一版');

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

  const withSecret = await json(
    await call(
      target,
      '/settings',
      settingsBody({ webdav: { url: 'https://dav.example/dav', username: 'me', password: 's3cret', prefix: 'sync' } })
    )
  );
  assert.equal(withSecret.settings.webdav.hasPassword, true, '页面只知道有没有，不知道是什么');
  assert.equal(withSecret.settings.webdav.password, '', '响应里没有明文');

  const credential = JSON.parse(fs.readFileSync(path.join(store, 'credentials.json'), 'utf8'));
  assert.deepEqual(credential, { webdavPassword: 's3cret' }, '密码落在本机凭据文件');
  const persisted = JSON.parse(fs.readFileSync(path.join(store, 'settings.json'), 'utf8'));
  assert.equal('password' in persisted.webdav, false, 'settings.json 不存密码');
  assert.equal('hasPassword' in persisted.webdav, false, '派生标志也不落盘');
  assert.equal(settingsLib.effective({}, store).webdav.password, 's3cret', '同步时从这里取密码');

  // The page reposts the webdav object it last saw; an empty password must not
  // wipe the stored one.
  const again = await json(
    await call(
      target,
      '/settings',
      settingsBody({ webdav: { url: 'https://dav.example/dav', username: 'me', password: '', prefix: 'sync' } })
    )
  );
  assert.equal(again.settings.webdav.hasPassword, true, '留空 = 不改');
  assert.equal(settingsLib.effective({}, store).webdav.password, 's3cret');

  const after = await json(await call(target, '/settings', { method: 'GET' }));
  assert.deepEqual(after.settings, again.settings);

  // Facts this machine keeps to itself are a setting, and the page is where they
  // are named: the list round-trips and lands in settings.json.
  assert.deepEqual(
    after.settings.exclude.config,
    [
      'agent-default-model',
      'ui-settings-account',
      'ui-settings-general',
      'session-log-deepseek',
      'agent-preset-registry',
      'permission',
      'llm-deepseek',
    ],
    '默认名单从设置里读得出来'
  );
  const keptHome = await json(await call(target, '/settings', settingsBody({ exclude: { config: ['permission'] } })));
  assert.deepEqual(keptHome.settings.exclude.config, ['permission'], '页面改的列表回来了');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(store, 'settings.json'), 'utf8')).exclude.config, ['permission'], '落在本机设置里');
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
    assert.match(pushed.archive, /__push\.json$/, '上传顺手留一个档');

    const archives = await json(await call(a, '/archives', { method: 'GET' }));
    assert.equal(archives.ok, true);
    assert.equal(archives.rows.length, 1);
    assert.deepEqual(archives.keep, { perSlot: 5, total: 30 }, '页面读得到配额');

    const b = machine('b');
    fs.rmSync(path.join(b.home, 'AGENTS.md'), { force: true });
    await call(b, '/settings', settingsBody({ webdav: { url: dav.url, prefix: 'qtrans' } }));
    const before = await json(await call(b, '/status', { method: 'GET' }));
    assert.equal(before.diff.counts.pull, 1);

    const pulled = await json(await call(b, '/pull', settingsBody({})));
    assert.deepEqual(pulled.wrote, ['AGENTS.md']);
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from A\n');

    const after = await json(await call(b, '/status', { method: 'GET' }));
    assert.equal(after.diff.counts.pull, 0);
    assert.equal(after.diff.counts.conflict, 0);

    // Picking a row in the picker is a restore, not a comparison: it applies the
    // archive outright and leaves the machine's own state archived behind it.
    const restored = await json(await call(b, '/pull', settingsBody({ archive: pushed.archive })));
    assert.equal(restored.ok, true);
    assert.equal(restored.restored, true);
    assert.match(restored.safety, /__pre-restore\.json$/);
  } finally {
    await dav.close();
  }
}

/** A held conflict is a result the page renders, not a failed request. */
async function testHeldConflictComesBackOk() {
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

    const held = await json(await call(b, '/pull', settingsBody({})));
    assert.equal(held.ok, true, '挂起是结果，不是请求失败');
    assert.deepEqual(held.pending.map((row) => row.key), ['AGENTS.md']);
    assert.equal(fs.readFileSync(path.join(b.home, 'AGENTS.md'), 'utf8'), '# from B\n');

    const after = await json(await call(b, '/status', { method: 'GET' }));
    assert.equal(after.diff.counts.push, 1, '顶着的一条下次仍算本机待上传');
  } finally {
    await dav.close();
  }
}

/** The delete button's one request: name in, fresh list back, live snapshot untouched. */
async function testDeleteArchiveOverHttp() {
  const dav = await startDav();
  try {
    const a = machine('a', { agents: '# from A\n' });
    await call(a, '/settings', settingsBody({ webdav: { url: dav.url, prefix: 'qtrans' } }));
    const pushed = await json(await call(a, '/push', settingsBody({})));
    const listed = await json(await call(a, '/archives', { method: 'GET' }));
    assert.equal(listed.rows.length, 1);

    const gone = await json(await call(a, '/archives/remove', settingsBody({ name: pushed.archive })));
    assert.equal(gone.ok, true);
    assert.equal(gone.removed, pushed.archive);
    assert.deepEqual(gone.rows, [], '响应带回删完的列表，页面不用再问一次');
    assert.equal(dav.store.has('/dav/qtrans/archive/' + pushed.archive), false);

    const refused = await json(await call(a, '/archives/remove', settingsBody({ name: '../state.json' })));
    assert.equal(refused.ok, false);
    assert.match(refused.error, /存档名不认识/);
    assert.equal(dav.store.has('/dav/qtrans/state.json'), true, '乱写的名字删不动当前版本');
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

/**
 * Load the browser half the way the page does: one module load, then `apply`
 * against a slots registry that records what was contributed.
 */
function loadClient() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8');
  const el = () => ({ setAttribute() {}, textContent: '', remove() {} });
  globalThis.document = { createElement: el, head: { appendChild() {} } };
  // One render pass can supply the whole hook sequence: the page calls useState
  // in a fixed order, so a preset list stands in for a mounted component.
  let preset = [];
  let cursor = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: () => [preset[cursor++], () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
  };
  let manifest = null;
  const run = new Function('window', source);
  run({ __ModuleLoader__: { load: (value) => { manifest = value; } } });
  const registered = [];
  const api = manifest.factory((name) => {
    if (name === 'react') return React;
    throw new Error('unexpected require: ' + name);
  });
  const ctx = {
    effect: (fn) => fn(),
    locale: { register: () => () => {}, bind: () => (key) => key, getLocale: () => ({ active: 'zh' }) },
    slots: {
      inject: (name, callback) => callback(),
      register: (options, Component) => (registered.push({ ...options, Component }), () => {}),
    },
  };
  api.apply(ctx);
  delete globalThis.document;
  return {
    id: manifest.id,
    api,
    registered,
    /** Render one page component with a given hook sequence. */
    render(Component, values) {
      preset = values || [];
      cursor = 0;
      return Component({});
    },
  };
}

/** Expand an element tree, so a painter error is a test failure rather than a blank page. */
function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  visit(node);
  walk(node.children, visit);
}

/** The one section whose heading carries this key, so an assertion can name a panel. */
function section(tree, title) {
  let found = null;
  walk(tree, (node) => {
    if (found || !node.props || node.props.className !== 'qtr-panel') return;
    const head = node.children[0];
    const label = head && head.children && head.children[0];
    if (label && label.children && label.children[0] === title) found = node;
  });
  return found;
}

function collect(tree, predicate) {
  const found = [];
  walk(tree, (node) => {
    if (node.props && predicate(node)) found.push(node);
  });
  return found;
}

async function testClientRegistersItsSeats() {
  const client = loadClient();
  assert.equal(client.id, 'dsh-qtrans');
  assert.deepEqual([...client.api.inject].sort(), ['locale', 'slots']);

  const seats = client.registered.map((row) => row.name + ':' + (row.key || row.id));
  assert.deepEqual(seats, ['plugins.bundle.config:dsh-qtrans', 'main:qtrans', 'sidebar.panellist:qtrans'], '设置页、主面板与左栏同一个 id');

  const row = client.registered.find((entry) => entry.name === 'sidebar.panellist');
  assert.equal(row.order, 20, '与 dsh-context 并列 20，同 order 靠后注册排在它下面');
  assert.equal(typeof row.label, 'function', '左栏的行名跟界面语言走');
  assert.equal(row.label(), 'panel');
  const glyph = row.Component({ size: 16 });
  assert.equal(glyph.type, 'svg', '左栏要的是直接画出来的图标，不是包装元素');
  assert.equal(glyph.props.width, 16);

  const page = client.registered.find((entry) => entry.name === 'main');
  assert.equal(page.Component().props.className, 'qtr-screen', '主面板给满高，页面自己滚动');

  // The form itself, painted once: the archive picker is a radio list whose
  // first row is always the relay's current version.
  const form = client.registered.find((entry) => entry.name === 'plugins.bundle.config').Component;
  // One hook sequence, reused: the page is a pure function of these values.
  const values = [
    {
      webdav: { url: 'https://dav.example', prefix: 'qtrans', hasPassword: true },
      include: {},
      keep: { perSlot: 5, total: 30 },
      exclude: {
        config: [
          'agent-default-model',
          'ui-settings-account',
          'ui-settings-general',
          'session-log-deepseek',
          'agent-preset-registry',
          'permission',
          'llm-deepseek',
          'session-title',
        ],
      },
      auto: { enabled: false, detectSeconds: 10, debounceSeconds: 30, intervalMinutes: 30, timeoutSeconds: 120, retrySeconds: 30, retryMaxSeconds: 600 },
    },
    { profile: 'desktop', home: '/home/u/.dsh', version: '0.2.0' },
    {
      diff: { counts: { push: 1, pull: 2, conflict: 0 }, rows: [] },
      local: {
        facts: 3,
        skipped: [],
        entries: [
          { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model' },
          { id: 'permission', name: '@deepseek-ai/dsh-permission' },
          { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai' },
          { id: 'ui-theme', name: '@deepseek-ai/dsh-ui-theme' },
          { id: 'ui-chat', name: '@deepseek-ai/dsh-ui-chat' },
          { id: 'agent-preset-registry', name: '@deepseek-ai/dsh-agent-preset-registry' },
          { id: 'session-log-deepseek', name: '@deepseek-ai/dsh-session-log-deepseek' },
          { id: 'permission', name: '@deepseek-ai/dsh-permission-presets' },
        ],
      },
      remote: { createdAt: '2026-12-07T12:00:00.000Z', facts: 3, originProfile: 'web', platform: 'win32', dsh: '1.0.0' },
      baseAt: null,
    },
    '',
    null,
    false,
    '',
    [
      { name: '20261207T121503123Z__DEVICE__web__push.json', at: '2026-12-07T12:15:03.123Z', device: 'DEVICE', profile: 'web', kind: 'push', bytes: 2048 },
    ],
    '',
    null,
  ];
  const tree = client.render(form, values);

  const badge = collect(tree, (node) => node.props.className === 'qtr-ver');
  assert.equal(badge.length, 1, '页头显示装的是哪一版');
  assert.deepEqual(badge[0].children, ['v0.2.0'], '版本来自 Host，不是页面自己猜的');

  const radios = collect(tree, (node) => node.props.type === 'radio');
  assert.equal(radios.length, 2, '一行中转站当前版本，一行那个档');
  assert.deepEqual(radios.map((node) => node.props.checked), [true, false], '默认选最新的');

  const labels = collect(tree, (node) => node.props.className === 'qtr-pick-label');
  assert.equal(labels[0].children[0], 'archiveLive');
  assert.match(labels[1].children[0], /DEVICE/, '档名带上设备与 profile');

  const numbers = collect(tree, (node) => node.props.type === 'number');
  assert.deepEqual(
    numbers.map((node) => node.props.value),
    ['5', '30', '10', '30', '30', '120', '30', '600'],
    '两档配额与自动保存的六个窗口都跟着设置走'
  );

  // Auto-save is its own panel: one switch, and the numbers only describe when
  // this machine speaks.
  const autoPanel = section(tree, 'secAuto');
  assert.ok(autoPanel, '自动保存面板画出来了');
  const autoSwitch = collect(autoPanel, (node) => node.props.type === 'checkbox');
  assert.equal(autoSwitch.length, 1);
  assert.equal(autoSwitch[0].props.checked, false, '默认关闭');
  assert.equal(
    collect(autoPanel, (node) => node.props.className === 'qtr-btn' && node.children[0] === 'save').length,
    1,
    '自动保存区自带保存按钮'
  );

  // One switch per word: several ids can answer the same question, and an entry
  // that stays home for good is not offered a choice at all.
  const chip = (id) =>
    collect(
      tree,
      (node) => node.props.className === 'qtr-chip' && typeof node.props.title === 'string' && node.props.title.split(' · ').indexOf(id) >= 0
    )[0];
  const box = (node) => collect(node, (candidate) => candidate.props.type === 'checkbox')[0];
  assert.ok(chip('llm-pi-ai'), '跟着走的条目在列');
  assert.equal(box(chip('llm-pi-ai')).props.checked, true, '勾着就是在同步');
  assert.ok(chip('session-title'), '被别处排除的条目仍出现，方便在这台机器上撤销');
  assert.equal(box(chip('session-title')).props.checked, false, '取消勾选的就是不同步');
  for (const id of settingsLib.DEFAULTS.exclude.config) {
    assert.equal(chip(id), undefined, id + ' 确定留在家，不占一行');
  }
  const uiChips = collect(
    tree,
    (node) => node.props.className === 'qtr-chip' && typeof node.props.title === 'string' && node.props.title.split(' · ').some((id) => id.indexOf('ui-') === 0)
  );
  assert.equal(uiChips.length, 1, '同一个词只出一个开关');
  assert.deepEqual(uiChips[0].props.title.split(' · ').sort(), ['ui-chat', 'ui-theme'], '组里带着所有同类条目');
  assert.equal(collect(tree, (node) => node.props.className === 'qtr-label' && node.children[0] === 'excludeLabel').length, 1, '这一组有名字');

  // Setup folds away once it is filled in: one summary line plus an Edit button.
  const folds = collect(tree, (node) => node.props.className === 'qtr-fold');
  assert.equal(folds.length, 1, '连接填好后收起成一行');
  assert.equal(folds[0].children[0].props.title, 'https://dav.example', '收起时仍看得出连的是哪');
  const edits = collect(tree, (node) => node.props.className === 'qtr-btn qtr-btn--ghost qtr-btn--sm' && node.children[0] === 'connEdit');
  assert.equal(edits.length, 1, '收起后留着编辑入口');

  // The sync half edits the same settings file, so it carries its own save —
  // reachable even while the connection block is folded away.
  const sync = section(tree, 'secSync');
  assert.ok(sync, '同步面板画出来了');
  const syncSaves = collect(sync, (node) => node.props.className === 'qtr-btn' && node.children[0] === 'save');
  assert.equal(syncSaves.length, 1, '同步区自带保存按钮');

  // Deleting an archive is armed by the picker: a row has to be chosen first, so
  // a stray press cannot remove the relay's history.
  const deleteButton = (root) =>
    collect(root, (node) => node.props.className === 'qtr-btn qtr-btn--ghost' && node.children[0] === 'forget');
  assert.equal(deleteButton(sync).length, 1, '存档可以逐个删');
  assert.equal(deleteButton(sync)[0].props.disabled, true, '选的是当前版本时不给删');
  const armed = client.render(
    form,
    values.map((value, index) => (index === 8 ? '20261207T121503123Z__DEVICE__web__push.json' : value))
  );
  assert.equal(deleteButton(armed)[0].props.disabled, false, '选中一个存档后就能删它');

  // Nothing to summarize before a relay exists, so the form opens itself.
  const blank = client.render(form, [
    { webdav: { url: '', prefix: 'qtrans' }, include: {}, keep: { perSlot: 5, total: 30 } },
    null,
    null,
    '',
    null,
    false,
    '',
    [],
    '',
    null,
  ]);
  assert.equal(collect(blank, (node) => node.props.className === 'qtr-fold').length, 0, '没配好时不收起');
  assert.equal(collect(blank, (node) => node.props.className === 'qtr-ver').length, 0, 'Host 没给版本就不画');
  assert.equal(collect(blank, (node) => node.props.placeholder === 'webdavUrlHint').length, 1, '没配好时直接给表单');
  assert.equal(collect(blank, (node) => node.props.className === 'qtr-btn' && node.children[0] === 'save').length, 3, '连接展开时三块各自有保存');

  // A page running ahead of its Host has no auto block to read: it must still
  // draw numbers, and the two lists must stay the same list.
  const blankNumbers = collect(blank, (node) => node.props.type === 'number').slice(2);
  const autoDefaults = settingsLib.DEFAULTS.auto;
  assert.deepEqual(
    blankNumbers.map((node) => node.props.value),
    [
      String(autoDefaults.detectSeconds),
      String(autoDefaults.debounceSeconds),
      String(autoDefaults.intervalMinutes),
      String(autoDefaults.timeoutSeconds),
      String(autoDefaults.retrySeconds),
      String(autoDefaults.retryMaxSeconds),
    ],
    'Host 没给 auto 时页面自己填默认值'
  );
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
  assert.equal(routes.size, 8, '两个半边都要装起来');
  assert.equal(command.name, 'qtrans');
}

/** A check that never reached GitHub is unknown, not up to date. */
function testUpdateSummaryIsHonest() {
  const client = loadClient();
  const t = (key) => key;

  const offline = client.api.describeUpdates(
    { rows: [{ name: 'dsh-qtrans', status: 'unreachable', error: '读不到那个提交的 package.json：请求超时（20 秒）' }] },
    t
  );
  assert.equal(offline.split('\n')[0], 'updateUnknown', '查不成不能说成最新');
  assert.match(offline, /请求超时/, '原因跟在后面');
  assert.ok(!offline.includes('updateCurrent'), '一行没查成，就足以否定"都是最新的"');

  const fresh = client.api.describeUpdates({ rows: [{ name: 'dsh-qtrans', status: 'current', from: '0.2.0' }] }, t);
  assert.equal(fresh, 'updateCurrent', '每一行都查成了才说最新');

  const behind = client.api.describeUpdates(
    { rows: [{ name: 'dsh-qtrans', status: 'behind', from: '0.1.0', version: '0.2.0', pinned: true }] },
    t
  );
  assert.equal(behind.split('\n')[0], 'updateFound');
  assert.match(behind, /0\.1\.0 → 0\.2\.0/);

  const mixed = client.api.describeUpdates(
    {
      rows: [
        { name: 'dsh-qtrans', status: 'current', from: '0.2.0' },
        { name: 'dsh-qtrans', status: 'unreachable', error: '请求超时（20 秒）' },
      ],
    },
    t
  );
  assert.equal(mixed.split('\n')[0], 'updateUnknown', '一行成功不能替另一行担保');
}

const tests = [
  testMountsEveryRoute,
  testPluginAppliesBothHalves,
  testClientRegistersItsSeats,
  testSettingsRoundTrip,
  testStatusUnconfigured,
  testPushAndPullOverHttp,
  testHeldConflictComesBackOk,
  testDeleteArchiveOverHttp,
  testWithoutCarrier,
  testUpdateWithoutManager,
  testUpdateSummaryIsHonest,
];

run(tests);
