'use strict';

/**
 * The one orchestration point. The /qtrans command and the settings page both
 * call here, so a sync has exactly one implementation.
 */

const archiveLib = require('./archive.js');
const { messageOf } = require('./errors.js');
const materializeLib = require('./materialize.js');
const planLib = require('./plan.js');
const state = require('./state.js');
const { WebDAV } = require('./webdav.js');

const SNAPSHOT = 'state.json';
const MAX_LISTED = 12;

function includeOf(settings) {
  return (settings && settings.include) || {};
}

function relayOf(settings, signal) {
  const webdav = (settings && settings.webdav) || {};
  const url = String(webdav.url || '').trim();
  if (!url) throw new Error('还没有配置 WebDAV 地址');
  return new WebDAV({ url, username: webdav.username, password: webdav.password, signal });
}

/** The relay folder this plugin owns; archives hang below it. */
function prefixOf(settings) {
  const webdav = (settings && settings.webdav) || {};
  return String(webdav.prefix || 'qtrans').trim() || 'qtrans';
}

function keyOf(settings) {
  return prefixOf(settings) + '/' + SNAPSHOT;
}

function listing(rows) {
  const shown = rows.slice(0, MAX_LISTED).map((row) => row.key);
  const rest = rows.length > shown.length ? ' 等 ' + rows.length + ' 项' : '';
  return shown.join('、') + rest;
}

function refusal(verb, conflicts, unseen, unseenLabel) {
  const parts = [];
  if (conflicts.length > 0) parts.push('两边都改过且不一样：' + listing(conflicts));
  if (unseen.length > 0) parts.push(unseenLabel + '：' + listing(unseen));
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
async function status(ctx, where, settings, options) {
  const local = await state.capture(ctx, where, includeOf(settings));
  const base = state.readBase(where.stateDir);
  let remote = null;
  let remoteError = '';
  try {
    const fetched = await relayOf(settings, options && options.signal).get(keyOf(settings));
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
  const relay = relayOf(settings, options && options.signal);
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
  if ((conflicts.length > 0 || incoming.length > 0) && !force) {
    throw new Error(refusal('上传', conflicts, incoming, '中转站有本机没见过的改动'));
  }

  await relay.ensureDir(key.split('/').slice(0, -1).join('/'));
  await relay.put(key, JSON.stringify(local, null, 2));
  // Declined names answer to the relay that declined them. One the relay has since
  // dropped must not stay declined forever: if another machine pushes that fact
  // back later, this machine has to attempt it again.
  const declined = {};
  const previous = base ? base.declined || {} : {};
  for (const name of Object.keys(previous)) if (remote && Object.hasOwn(remote.facts, name)) declined[name] = previous[name];
  state.writeBase(where.stateDir, local, declined);

  // The archive is a copy of what just landed, never a second truth: a relay
  // that refuses to keep one has not failed the push, so this reports instead
  // of throwing.
  const warnings = [];
  const limits = archiveLib.limitsOf(settings);
  let archive = '';
  let pruned = { removed: [], failed: [] };
  if (limits.perSlot > 0 && limits.total > 0) {
    try {
      archive = await archiveLib.write(relay, prefixOf(settings), local, 'push');
      pruned = await archiveLib.prune(relay, prefixOf(settings), limits);
    } catch (error) {
      warnings.push('存档没写成: ' + messageOf(error));
    }
  }
  for (const row of pruned.failed) warnings.push('旧存档没删掉 ' + row.name + ': ' + row.error);

  return {
    facts: state.count(local.facts),
    key,
    archive,
    pruned: pruned.removed,
    warnings,
    diff: summarize(diff),
    forced: force && conflicts.length + incoming.length > 0,
    skipped: local.skipped,
  };
}

async function pull(ctx, where, settings, options) {
  const chosen = String((options && options.archive) || '').trim();
  if (chosen) return restore(ctx, where, settings, chosen, options);
  const relay = relayOf(settings, options && options.signal);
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
  if ((conflicts.length > 0 || outgoing.length > 0) && !force) {
    throw new Error(refusal('拉取', conflicts, outgoing, '本机有中转站没见过的改动'));
  }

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
  const failed = applied.failed.slice();
  // The baseline is the value both sides agreed on, and a fact that did not land
  // here was never agreed. Recording the relay's copy anyway would read as "the
  // user deleted it on this machine" on the next comparison, and one plain push
  // would then erase it from the relay.
  const agreed = Object.assign(Object.create(null), remote.facts);
  for (const row of applied.failed) delete agreed[row.key];
  const removed = [];
  for (const key of gone) {
    try {
      if (materializeLib.remove(where, key).status === 'removed') removed.push(key);
    } catch (error) {
      // The file is still here, so the baseline keeps the value this machine has:
      // the next comparison asks for the same deletion instead of inventing a
      // conflict out of a removal that never happened.
      agreed[key] = local.facts[key];
      failed.push({ key, error: messageOf(error) });
    }
  }

  // A fact this machine cannot represent stays declined until the relay drops it,
  // otherwise it would resurface as a local change and invite a push that deletes it.
  const next = {};
  const previous = base ? base.declined || {} : {};
  for (const name of Object.keys(previous)) if (Object.hasOwn(remote.facts, name)) next[name] = previous[name];
  for (const row of applied.skipped) if (row.reason !== 'same') next[row.key] = row.reason;
  state.writeBase(where.stateDir, { createdAt: remote.createdAt, facts: agreed }, next);

  return {
    wrote: applied.applied.map((row) => row.key),
    removed,
    skipped: applied.skipped,
    failed,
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

/**
 * Put this machine back on one archived snapshot.
 *
 * A restore is a time machine, not a merge: the archive wins outright and no
 * conflict gate stands in the way, because picking one was the decision. What
 * that costs is exactly what the local copy is for, so this machine's own facts
 * are archived before anything is written.
 */
async function restore(ctx, where, settings, name, options) {
  const relay = relayOf(settings, options && options.signal);
  const prefix = prefixOf(settings);
  const doc = await archiveLib.read(relay, prefix, name);

  const local = await state.capture(ctx, where, includeOf(settings));
  const warnings = [];
  let safety = '';
  const limits = archiveLib.limitsOf(settings);
  if (limits.perSlot > 0 && limits.total > 0) {
    try {
      safety = await archiveLib.write(relay, prefix, local, 'pre-restore');
    } catch (error) {
      warnings.push('恢复前的状态没存成: ' + messageOf(error));
    }
    // The safety copy answers to the same quota as every other archive, so a run
    // of restores cannot grow the relay without bound.
    if (safety) {
      try {
        const pruned = await archiveLib.prune(relay, prefix, limits);
        for (const row of pruned.failed) warnings.push('旧存档没删掉 ' + row.name + ': ' + row.error);
      } catch (error) {
        warnings.push('存档没剪掉: ' + messageOf(error));
      }
    }
  } else {
    warnings.push('存档已关闭：这次没有留恢复前的存档');
  }

  const applied = await materializeLib.materialize(ctx, where, doc.facts);
  const failed = applied.failed.slice();

  // A file the archive does not carry is a file this machine did not have then.
  // Config and plugin facts have no removal — DSH has no delete for an override
  // — so those stay, and are reported rather than left to resurface as a diff.
  const removed = [];
  const kept = [];
  const agreed = Object.assign(Object.create(null), doc.facts);
  for (const row of applied.failed) delete agreed[row.key];
  for (const key of Object.keys(local.facts)) {
    if (Object.hasOwn(doc.facts, key)) continue;
    try {
      if (materializeLib.remove(where, key).status === 'removed') removed.push(key);
      else kept.push(key);
    } catch (error) {
      agreed[key] = local.facts[key];
      failed.push({ key, error: messageOf(error) });
    }
  }

  const next = {};
  for (const row of applied.skipped) if (row.reason !== 'same') next[row.key] = row.reason;
  // The baseline becomes the archive itself: keeping the old one would make the
  // diff read this restore as a relay-side change and refuse to move on.
  state.writeBase(where.stateDir, { createdAt: doc.createdAt, facts: agreed }, next);

  return {
    restored: true,
    archive: name,
    safety,
    warnings,
    kept,
    wrote: applied.applied.map((row) => row.key),
    removed,
    skipped: applied.skipped,
    failed,
    declined: next,
    forced: true,
    source: {
      machine: doc.machine,
      platform: doc.platform,
      dsh: doc.dsh,
      originProfile: doc.originProfile,
      createdAt: doc.createdAt,
    },
  };
}

/** The archives the relay holds, newest first, with the quota they answer to. */
async function archives(settings, options) {
  const relay = relayOf(settings, options && options.signal);
  const prefix = prefixOf(settings);
  return { prefix, keep: archiveLib.limitsOf(settings), rows: await archiveLib.list(relay, prefix) };
}

async function ping(settings, options) {
  const relay = relayOf(settings, options && options.signal);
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

module.exports = { archives, keyOf, ping, prefixOf, pull, push, refusal, restore, status };
