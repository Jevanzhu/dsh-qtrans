'use strict';

/**
 * The one orchestration point. The /qtrans command and the settings page both
 * call here, so a sync has exactly one implementation.
 */

const materializeLib = require('./materialize.js');
const planLib = require('./plan.js');
const state = require('./state.js');
const { WebDAV } = require('./webdav.js');

const SNAPSHOT = 'state.json';
const MAX_LISTED = 12;

function includeOf(settings) {
  return (settings && settings.include) || {};
}

function relayOf(settings) {
  const webdav = (settings && settings.webdav) || {};
  const url = String(webdav.url || '').trim();
  if (!url) throw new Error('还没有配置 WebDAV 地址');
  const env = String(webdav.passwordEnv || '').trim();
  const password = env ? String(process.env[env] || '') : '';
  if (env && !password) throw new Error('环境变量 ' + env + ' 未设置');
  return new WebDAV({ url, username: webdav.username, password });
}

function keyOf(settings) {
  const webdav = (settings && settings.webdav) || {};
  const prefix = String(webdav.prefix || 'qtrans').trim() || 'qtrans';
  return prefix + '/' + SNAPSHOT;
}

function listing(rows) {
  const shown = rows.slice(0, MAX_LISTED).map((row) => row.key);
  const rest = rows.length > shown.length ? ' 等 ' + rows.length + ' 项' : '';
  return shown.join('、') + rest;
}

function refusal(verb, conflicts, incoming) {
  const parts = [];
  if (conflicts.length > 0) parts.push('两边都改过且不一样：' + listing(conflicts));
  if (incoming.length > 0) parts.push('中转站有本机没见过的改动：' + listing(incoming));
  return '不能' + verb + '。' + parts.join('；') + '。确认要覆盖就加 --force。';
}

function summarize(diff) {
  return {
    counts: diff.counts,
    rows: diff.rows.filter((row) => row.action !== 'same').slice(0, MAX_LISTED * 2),
    total: diff.rows.length,
  };
}

/**
 * Compare this machine, the relay, and the last synced state.
 * @returns Facts counts, the remote header, and the diff — null when the relay is unreachable.
 */
async function status(ctx, where, settings) {
  const local = await state.capture(ctx, where, includeOf(settings));
  const base = state.readBase(where.stateDir);
  let remote = null;
  let remoteError = '';
  try {
    const fetched = await relayOf(settings).get(keyOf(settings));
    if (fetched.status === 200) remote = state.parse(fetched.text);
  } catch (error) {
    remoteError = error && error.message ? String(error.message) : String(error);
  }

  const diff = remoteError
    ? null
    : planLib.compare(base ? base.facts : {}, local.facts, remote ? remote.facts : {}, base ? base.declined : {});

  return {
    local: { facts: state.count(local.facts), skipped: local.skipped },
    remote: remote
      ? {
          createdAt: remote.createdAt,
          machine: remote.machine,
          platform: remote.platform,
          dsh: remote.dsh,
          originProfile: remote.originProfile,
          facts: state.count(remote.facts),
        }
      : null,
    baseAt: base ? base.createdAt : null,
    key: keyOf(settings),
    diff: diff ? summarize(diff) : null,
    remoteError,
  };
}

async function push(ctx, where, settings, options) {
  const relay = relayOf(settings);
  const key = keyOf(settings);
  const local = await state.capture(ctx, where, includeOf(settings));
  const base = state.readBase(where.stateDir);

  const fetched = await relay.get(key);
  if (fetched.status >= 400 && fetched.status !== 404) throw new Error('读取中转站失败: ' + fetched.status);
  const remote = fetched.status === 200 ? state.parse(fetched.text) : null;

  const diff = planLib.compare(base ? base.facts : {}, local.facts, remote ? remote.facts : {}, base ? base.declined : {});
  const conflicts = planLib.actionable(diff, 'conflict');
  const incoming = planLib.actionable(diff, 'pull');
  const force = Boolean(options && options.force);
  if ((conflicts.length > 0 || incoming.length > 0) && !force) throw new Error(refusal('上传', conflicts, incoming));

  await relay.ensureDir(key.split('/').slice(0, -1).join('/'));
  await relay.put(key, JSON.stringify(local, null, 2));
  state.writeBase(where.stateDir, local, base ? base.declined : {});

  return {
    facts: state.count(local.facts),
    key,
    diff: summarize(diff),
    forced: force && conflicts.length + incoming.length > 0,
    skipped: local.skipped,
  };
}

async function pull(ctx, where, settings, options) {
  const relay = relayOf(settings);
  const key = keyOf(settings);
  const fetched = await relay.get(key);
  if (fetched.status === 404) throw new Error('中转站还没有快照：先在一台机器上上传');
  if (fetched.status >= 400) throw new Error('读取中转站失败: ' + fetched.status);
  const remote = state.parse(fetched.text);

  const local = await state.capture(ctx, where, includeOf(settings));
  const base = state.readBase(where.stateDir);
  const declined = base ? base.declined : {};
  const diff = planLib.compare(base ? base.facts : {}, local.facts, remote.facts, declined);
  // Nothing synced here yet is not a conflict: there is no common ancestor to say
  // which side moved. A first pull adopts the relay, and leaves facts that only
  // exist here alone; a first push keeps its guard, because that one deletes.
  const first = base === null;
  const conflicts = first ? [] : planLib.actionable(diff, 'conflict');
  const outgoing = first ? [] : planLib.actionable(diff, 'push');
  const force = Boolean(options && options.force);
  if ((conflicts.length > 0 || outgoing.length > 0) && !force) throw new Error(refusal('拉取', conflicts, outgoing));

  // A forced pull resolves conflicts the same way it resolves everything else:
  // the relay wins. Anything else would report success and change nothing.
  const taking = diff.rows.filter(
    (row) => row.action === 'pull' || (row.action === 'conflict' && (first || force))
  );
  const facts = {};
  const gone = [];
  for (const row of taking) {
    if (Object.hasOwn(remote.facts, row.key)) facts[row.key] = remote.facts[row.key];
    else gone.push(row.key);
  }

  const applied = await materializeLib.materialize(ctx, where, facts);
  const removed = [];
  for (const key of gone) {
    if (materializeLib.remove(where, key).status === 'removed') removed.push(key);
  }

  // A fact this machine cannot represent stays declined until the relay drops it,
  // otherwise it would resurface as a local change and invite a push that deletes it.
  const next = {};
  const previous = base ? base.declined || {} : {};
  for (const name of Object.keys(previous)) if (Object.hasOwn(remote.facts, name)) next[name] = previous[name];
  for (const row of applied.skipped) if (row.reason !== 'same') next[row.key] = row.reason;
  state.writeBase(where.stateDir, remote, next);

  return {
    wrote: applied.applied.map((row) => row.key),
    removed,
    skipped: applied.skipped,
    failed: applied.failed,
    declined: next,
    source: {
      machine: remote.machine,
      platform: remote.platform,
      dsh: remote.dsh,
      originProfile: remote.originProfile,
      createdAt: remote.createdAt,
    },
    forced: force && conflicts.length + outgoing.length > 0,
  };
}

async function ping(settings) {
  const relay = relayOf(settings);
  const key = keyOf(settings);
  const dir = key.split('/').slice(0, -1).join('/');
  const probe = dir + '/probe.json';
  const started = Date.now();
  await relay.ensureDir(dir);
  const body = JSON.stringify({ at: new Date().toISOString() });
  await relay.put(probe, body);
  const fetched = await relay.get(probe);
  await relay.remove(probe);
  return { ms: Date.now() - started, bytes: body.length, prefix: key, read: fetched.status };
}

module.exports = { keyOf, ping, pull, push, refusal, status };
