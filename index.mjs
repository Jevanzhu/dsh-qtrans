import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const autoLib = require('./lib/auto.js');
const homeLib = require('./lib/home.js');
const port = require('./lib/port.js');
const settingsLib = require('./lib/settings.js');
const updateLib = require('./lib/update.js');
const { registerRoutes } = require('./lib/routes.js');

export const name = 'dsh-qtrans';

export const inject = ['commands', 'connection'];

const USAGE = [
  '/qtrans status — 本机、中转站与上次同步的差异',
  '/qtrans push [--force] — 把两条共享配置与本机插件清单上传，顺手留一个存档',
  '/qtrans pull [--force] — 拉取两条共享配置，并按本机环境填进来',
  '/qtrans plugins — 看中转站插件清单与本机的差别',
  '/qtrans install <插件名…> — 从清单里手动安装（不会自动装）',
  '/qtrans archives — 列出中转站上的存档',
  '/qtrans restore <存档名> — 回到某一个存档（恢复前的状态也会留档）',
  '/qtrans delete <存档名> — 删掉中转站上的一个存档，删了就回不去',
  '/qtrans ping — 测试 WebDAV 可达性',
  '/qtrans update [--check] — 从 Git 仓库安装时更新本插件',
].join('\n');

function formatTime(value) {
  if (!value) return '(无)';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', { hour12: false });
}

function describeStatus(result) {
  const lines = [];
  const skipped = result.local.skipped.length > 0 ? '（跳过 ' + result.local.skipped.length + ' 项）' : '';
  lines.push('本机 ' + result.local.facts + ' 条共享配置' + skipped + '，插件 ' + (result.local.plugins || []).length + ' 个');
  if (result.remoteError) lines.push('中转站不可达: ' + result.remoteError);
  else if (!result.remote) lines.push('中转站还没有快照');
  else {
    lines.push(
      '中转站 ' +
        result.remote.facts +
        ' 条共享配置、' +
        (result.remote.plugins || 0) +
        ' 个插件（' +
        formatTime(result.remote.createdAt) +
        ' · ' +
        (result.remote.originProfile || '?') +
        ' · ' +
        (result.remote.platform || '?') +
        ' · dsh ' +
        (result.remote.dsh || '?') +
        '）'
    );
  }
  lines.push('上次同步: ' + formatTime(result.baseAt));
  lines.push('同步范围：自定义提供商、插件市场来源；其余由每台机器自己决定');

  if (!result.diff) {
    lines.push('差异未知：中转站不可达');
    return lines.join('\n');
  }
  if (result.remote && result.remote.outOfScope > 0) {
    lines.push('中转站另有 ' + result.remote.outOfScope + ' 条旧版本留下的条目，不会落地');
  }
  if (result.plugins) {
    const counts = result.plugins.counts;
    lines.push(
      '插件清单：可安装 ' +
        counts.install +
        '，可更新 ' +
        counts.update +
        '，开关不同 ' +
        counts.switch +
        '，已一致 ' +
        counts.same +
        '，仅本机 ' +
        counts.local
    );
    for (const row of result.plugins.rows.filter((item) => item.state === 'install' || item.state === 'update').slice(0, 8)) {
      lines.push('  ' + (row.state === 'install' ? '可装' : '可更新') + '  ' + row.name + '  ' + row.spec);
    }
    if (counts.install + counts.update > 0) lines.push('用 /qtrans install <插件名> 手动安装，或用设置页勾选');
  }
  const counts = result.diff.counts;
  lines.push('待上传 ' + counts.push + '，待拉取 ' + counts.pull + '，挂起 ' + counts.conflict);
  for (const row of result.diff.rows.slice(0, 12)) {
    lines.push('  ' + row.action + '  ' + row.key + (row.note ? '（' + row.note + '）' : ''));
  }
  return lines.join('\n');
}

function describePush(result) {
  const lines = ['已上传 ' + result.facts + ' 条共享配置、' + result.plugins + ' 个插件清单 → ' + result.key];
  if (result.forced) lines.push('（强制覆盖，中转站原有 ' + (result.diff.counts.pull + result.diff.counts.conflict) + ' 项改动被盖掉）');
  if (result.unchanged) lines.push('（中转站已经是这些值，这次没有写入）');
  for (const row of result.resolved || []) lines.push('  按版本  ' + row.key + '（' + row.note + '）');
  for (const row of result.pending || []) lines.push('  挂起  ' + row.key + '（' + row.note + '）');
  if (result.dropped && result.dropped.length > 0) lines.push('  不同步  ' + result.dropped.length + ' 条（旧版本留下的条目）');
  if (result.skipped.length > 0) lines.push('跳过: ' + result.skipped.join('；'));
  return lines.join('\n');
}

function describeUpdate(result) {
  const rows = result.rows || [];
  const lines = [];
  for (const row of rows) {
    const how = row.pinned ? '' : '（未钉提交，将按新提交重装）';
    if (row.status === 'current') lines.push('最新     ' + row.name + ' ' + row.from);
    else if (row.status === 'behind') lines.push('可更新   ' + row.name + ' ' + row.from + ' → ' + row.version + how);
    else if (row.status === 'same-version') lines.push('版本未提高 ' + row.name + '：' + row.error);
    else if (row.status === 'older') lines.push('版本更低 ' + row.name + '：' + row.error);
    else lines.push('检查失败 ' + row.name + '：' + row.error);
  }
  if (rows.length === 0) lines.push('本插件不是从 Git 仓库安装的，更新交给插件页');
  for (const row of result.applied || []) {
    if (row.ok) lines.push((row.reinstalled ? '已重装   ' : '已更新   ') + row.name + ' ' + row.from + ' → ' + row.to);
    else lines.push('更新失败 ' + row.name + '：' + row.error);
  }
  if ((result.applied || []).some((row) => row.ok)) lines.push('重启 DSH 后生效');
  return lines.join('\n');
}

function describeArchives(result) {
  const lines = ['中转站 ' + result.prefix + '：' + result.rows.length + ' 个存档'];
  lines.push('保留 每档位 ' + result.keep.perSlot + ' 份，共 ' + result.keep.total + ' 份');
  for (const row of result.rows.slice(0, 20)) {
    const kind = row.kind === 'pre-restore' ? '（恢复前）' : '';
    const size = row.bytes ? '  ' + Math.max(1, Math.round(row.bytes / 1024)) + ' KB' : '';
    lines.push('  ' + formatTime(row.at) + '  ' + row.device + ' · ' + row.profile + kind + size);
  }
  if (result.rows.length > 20) lines.push('  …还有 ' + (result.rows.length - 20) + ' 个');
  if (result.rows.length > 0) lines.push('/qtrans restore <存档名> 回到其中一个；/qtrans delete <存档名> 删掉一个');
  return lines.join('\n');
}

function describePlugins(result) {
  if (!result.plugins) return '中转站不可达' + (result.remoteError ? '：' + result.remoteError : '');
  const lines = ['插件清单：' + result.plugins.total + ' 个'];
  const label = {
    install: '可安装',
    update: '可更新',
    switch: '开关不同',
    same: '已一致',
    local: '仅本机',
    blocked: '本机路径',
  };
  for (const row of result.plugins.rows) {
    lines.push('  ' + String(label[row.state] || row.state) + '  ' + row.name + '  ' + row.spec);
  }
  lines.push('在设置页勾选，或用 /qtrans install <插件名…>；不会自动安装');
  return lines.join('\n');
}

function describeInstall(result) {
  const ok = (result.results || []).filter((row) => row.ok);
  const bad = (result.results || []).filter((row) => !row.ok);
  const lines = ['已安装或已对齐 ' + ok.length + ' 个'];
  for (const row of ok) lines.push('  ' + row.name + (row.status === 'switch' ? '  开关已改' : ''));
  for (const row of bad) lines.push('  失败  ' + row.name + '：' + row.error);
  if (ok.length > 0) lines.push('重启 DSH 后生效');
  return lines.join('\n');
}

function describeForget(result) {
  const lines = ['已删除存档 ' + result.removed];
  lines.push('中转站还剩 ' + result.rows.length + ' 个存档');
  return lines.join('\n');
}

function describePull(result) {
  const lines = ['写入 ' + result.wrote.length + ' 条共享配置'];
  if (result.restored) lines.unshift('已恢复到存档 ' + result.archive);
  if (result.kept && result.kept.length > 0) {
    lines.push('  保留  ' + result.kept.length + ' 条本机独有的配置（DSH 没有删除它们的接口）');
  }
  if (result.safety) lines.push('恢复前的状态存成 ' + result.safety);
  for (const row of result.warnings || []) lines.push('  提示  ' + row);
  for (const row of result.skipped) {
    lines.push('  跳过  ' + row.key + '（' + (row.detail || row.reason) + '）');
  }
  for (const row of result.failed) lines.push('  失败  ' + row.key + ': ' + row.error);
  for (const row of result.resolved || []) lines.push('  按版本  ' + row.key + '（' + row.note + '）');
  for (const row of result.pending || []) lines.push('  挂起  ' + row.key + '（' + row.note + '）');
  for (const row of result.unsent || []) lines.push('  未上传  ' + row.key + '（' + row.note + '）');
  if (result.dropped && result.dropped.length > 0) lines.push('  不同步  ' + result.dropped.length + ' 条（旧版本留下的条目）');
  lines.push(
    '来自 ' +
      (result.source.originProfile || '?') +
      '（' +
      (result.source.platform || '?') +
      ' · dsh ' +
      (result.source.dsh || '?') +
      '）'
  );
  if (result.wrote.length > 0) lines.push('重启 DSH 后配置生效');
  return lines.join('\n');
}

async function run(ctx, config, args, signal) {
  const where = homeLib.contextOf(ctx);
  const settings = settingsLib.effective(config, where.stateDir);
  const sub = args[0] || 'status';

  switch (sub) {
    case 'status':
      return describeStatus(await port.status(ctx, where, settings, { signal }));
    case 'plugins':
      return describePlugins(await port.status(ctx, where, settings, { signal }));
    case 'install': {
      const names = args.slice(1);
      if (names.length === 0) throw new Error('要装哪一个？先跑 /qtrans plugins 看清单');
      return describeInstall(await port.install(ctx, settings, names, { signal }));
    }
    case 'push':
      return describePush(await port.push(ctx, where, settings, { force: args.includes('--force'), signal }));
    case 'pull':
      return describePull(await port.pull(ctx, where, settings, { force: args.includes('--force'), signal }));
    case 'archives':
      return describeArchives(await port.archives(settings, { signal }));
    case 'restore': {
      const name = args[1];
      if (!name) throw new Error('要恢复哪一个？先跑 /qtrans archives 看名字');
      return describePull(await port.pull(ctx, where, settings, { archive: name, signal }));
    }
    case 'delete': {
      const name = args[1];
      if (!name) throw new Error('要删哪一个？先跑 /qtrans archives 看名字');
      return describeForget(await port.removeArchive(settings, name, { signal }));
    }
    case 'ping': {
      const result = await port.ping(settings, { signal });
      return '连接正常 ' + result.ms + 'ms，' + result.bytes + 'B@' + result.prefix;
    }
    case 'update':
      return describeUpdate(await updateLib.update(ctx, { apply: !args.includes('--check') }));
    case 'help':
      return USAGE;
    default:
      throw new Error('未知子命令 "' + sub + '"\n\n' + USAGE);
  }
}

export function apply(ctx, config) {
  const settings = config || {};
  ctx.effect(() =>
    ctx.commands.register({
      name: 'qtrans',
      description: '跨机器迁移 DSH 配置：搬事实，目标机按自己的版本与平台重新生成',
      input: { hint: 'status | push | pull | plugins | install | archives | restore | ping | update' },
      handler: async (invocation) => {
        const raw = String(invocation.rawInput || '').trim();
        const args = raw.split(/\s+/).filter(Boolean);
        try {
          return { kind: 'success', text: await run(ctx, settings, args, invocation.signal) };
        } catch (error) {
          return { kind: 'error', text: error && error.message ? error.message : String(error) };
        }
      },
    })
  );

  try {
    registerRoutes(ctx, settings);
  } catch (error) {
    const text = error && error.stack ? error.stack : String(error);
    console.warn('dsh-qtrans: 浏览器路由注册失败，命令仍可用 —', text);
  }

  // Auto-save is the same core with one more caller: it publishes, and a pull
  // stays something a person does. Settings are read on every tick, so the page
  // takes effect without a restart.
  try {
    const live = () => settingsLib.effective(config, homeLib.contextOf(ctx).stateDir);
    const loop = autoLib.createLoop({
      settings: () => live(),
      fingerprint: () => autoLib.fingerprint(ctx, homeLib.contextOf(ctx)),
      inspect: async () => {
        const where = homeLib.contextOf(ctx);
        const status = await port.status(ctx, where, live(), {});
        return status.diff ? status.diff.counts : null;
      },
      publish: async (limits) => {
        const where = homeLib.contextOf(ctx);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), limits.timeoutSeconds * 1000);
        if (timer && typeof timer.unref === 'function') timer.unref();
        try {
          return await port.push(ctx, where, live(), { signal: controller.signal });
        } finally {
          clearTimeout(timer);
        }
      },
      log: (line) => {
        if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn('dsh-qtrans: ' + line);
      },
    });
    ctx.effect(() => loop.start(), 'qtrans: auto-save');
  } catch (error) {
    const text = error && error.stack ? error.stack : String(error);
    console.warn('dsh-qtrans: 自动保存没起来，手动同步仍可用 —', text);
  }
}
