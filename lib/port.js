'use strict';

/**
 * The one orchestration point. The /qtrans command and the settings page both
 * call here, so a sync has exactly one implementation.
 */

const { isDeepStrictEqual } = require('node:util');

const archiveLib = require('./archive.js');
const { messageOf } = require('./errors.js');
const materializeLib = require('./materialize.js');
const planLib = require('./plan.js');
const scope = require('./scope.js');
const state = require('./state.js');
const verdict = require('./verdict.js');
const { WebDAV } = require('./webdav.js');

const SNAPSHOT = 'state.json';
const MAX_LISTED = 12;

function includeOf(settings) {
  return (settings && settings.include) || {};
}

/** The facts this machine keeps to itself, by kind. */
function excludeOf(settings) {
  return (settings && settings.exclude) || {};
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

/**
 * Why an upload stops, and the two ways forward.
 *
 * Only an upload refuses: it would write this machine's facts over changes it has
 * never seen, and the document it writes back would then read as agreement on
 * them, so the next upload would revert the other machine. A pull takes only what
 * the relay moved, so it has nothing to protect and no reason to stop.
 */
function refusal(verb, unseen, unseenLabel, held) {
  const parts = [unseenLabel + '：' + listing(unseen)];
  if (held && held.length > 0) parts.push('另有 ' + held.length + ' 条两边都改过，会挂起等你决定');
  return '不能' + verb + '。' + parts.join('；') + '。先拉取能把中转站这些改动带回来；确认要用本机的值盖掉就加 --force。';
}

/** Whether two fact maps hold the same values, whatever order the keys came in. */
function sameFacts(left, right) {
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(right, key) || !isDeepStrictEqual(left[key], right[key])) return false;
  }
  return true;
}

/** The rows the comparison settled without asking, with the reason it used. */
function reportOf(diff) {
  return diff.rows
    .filter((row) => row.resolved)
    .map((row) => ({ key: row.key, action: row.action, note: row.note || '' }));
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
  const include = includeOf(settings);
  const exclude = excludeOf(settings);
  const local = await state.capture(ctx, where, include, exclude);
  const base = state.readBase(where.stateDir);
  let remote = null;
  let remoteFacts = {};
  let outOfScope = [];
  let remoteError = '';
  try {
    const fetched = await relayOf(settings, options && options.signal).get(keyOf(settings));
    if (fetched.status === 200) {
      remote = state.parse(fetched.text);
      const travelling = scope.filter(remote.facts, include, exclude);
      remoteFacts = travelling.facts;
      outOfScope = travelling.dropped;
    }
  } catch (error) {
    remoteError = error && error.message ? String(error.message) : String(error);
  }

  const seen = scope.filter(base ? base.facts : {}, include, exclude).facts;
  const diff = remoteError
    ? null
    : planLib.compare(seen, local.facts, remoteFacts, base ? base.declined : {}, { resolve: verdict.resolve });

  return {
    local: { facts: state.count(local.facts), skipped: local.skipped, entries: local.entries },
    remote: remote
      ? {
          createdAt: remote.createdAt,
          machine: remote.machine,
          platform: remote.platform,
          dsh: remote.dsh,
          originProfile: remote.originProfile,
          facts: state.count(remoteFacts),
          outOfScope: outOfScope.length,
        }
      : null,
    baseAt: base ? base.createdAt : null,
    key: keyOf(settings),
    diff: diff ? summarize(diff) : null,
    remoteError,
  };
}

async function push(ctx, where, settings, options) {
  const include = includeOf(settings);
  const exclude = excludeOf(settings);
  const relay = relayOf(settings, options && options.signal);
  const key = keyOf(settings);
  const local = await state.capture(ctx, where, include, exclude);
  const base = state.readBase(where.stateDir);

  const fetched = await relay.get(key);
  if (fetched.status >= 400 && fetched.status !== 404) throw new Error('读取中转站失败: ' + fetched.status);
  const remoteDoc = fetched.status === 200 ? state.parse(fetched.text) : null;
  const remote = scope.filter(remoteDoc ? remoteDoc.facts : {}, include, exclude);
  const seen = scope.filter(base ? base.facts : {}, include, exclude).facts;

  const diff = planLib.compare(seen, local.facts, remote.facts, base ? base.declined : {}, { resolve: verdict.resolve });
  const force = Boolean(options && options.force);
  const incoming = planLib.actionable(diff, 'pull');
  const held = planLib.actionable(diff, 'conflict');
  // A row the comparison settled is not "unseen" — the resolver read both values.
  // Only a change nothing can judge stands in the way of an upload.
  const unseen = incoming.filter((row) => !row.resolved);
  if (unseen.length > 0 && !force) {
    throw new Error(refusal('上传', unseen, '中转站有本机没见过的改动', held));
  }

  // What lands on the relay is the diff, not this machine: a fact the comparison
  // gave to the relay is published as the relay has it, and a held one is left
  // where it is. An upload must never move a value backwards, and holding a
  // conflict costs nothing while both copies exist.
  const facts = {};
  for (const row of diff.rows) {
    const source = force || row.action === 'push' || row.action === 'same' ? local.facts : remote.facts;
    if (Object.hasOwn(source, row.key)) facts[row.key] = source[row.key];
  }
  // A fact this machine keeps to itself is not this machine's to delete: the
  // relay's copy stays for whoever still wants it. Dropping it here would turn
  // one machine's setting into another machine's missing entry.
  for (const key of Object.keys(remoteDoc ? remoteDoc.facts : {})) {
    if (scope.stayedHome(exclude, key)) facts[key] = remoteDoc.facts[key];
  }
  // The entry list is this machine's screen, not a fact: it never travels.
  const { entries: _entries, ...doc } = Object.assign({}, local, { facts });

  // A write that would only move the relay's timestamp is not a publish: the
  // facts are already there. Auto-save calls this often enough that the
  // difference matters.
  const unchanged = remoteDoc !== null && sameFacts(remoteDoc.facts, facts);
  if (!unchanged) {
    await relay.ensureDir(key.split('/').slice(0, -1).join('/'));
    await relay.put(key, JSON.stringify(doc, null, 2));
  }
  // Declined names answer to the relay that declined them. One the relay has since
  // dropped must not stay declined forever: if another machine pushes that fact
  // back later, this machine has to attempt it again.
  const declined = {};
  const previous = base ? base.declined || {} : {};
  for (const name of Object.keys(previous)) if (Object.hasOwn(remote.facts, name)) declined[name] = previous[name];
  state.writeBase(where.stateDir, doc, declined);

  // The archive is a copy of what just landed, never a second truth: a relay
  // that refuses to keep one has not failed the push, so this reports instead
  // of throwing.
  const warnings = [];
  const limits = archiveLib.limitsOf(settings);
  let archive = '';
  let pruned = { removed: [], failed: [] };
  if (!unchanged && limits.perSlot > 0 && limits.total > 0) {
    try {
      archive = await archiveLib.write(relay, prefixOf(settings), doc, 'push');
      pruned = await archiveLib.prune(relay, prefixOf(settings), limits);
    } catch (error) {
      warnings.push('存档没写成: ' + messageOf(error));
    }
  }
  for (const row of pruned.failed) warnings.push('旧存档没删掉 ' + row.name + ': ' + row.error);

  return {
    facts: state.count(facts),
    key,
    archive,
    pruned: pruned.removed,
    warnings,
    diff: summarize(diff),
    unchanged,
    pending: held.map((row) => ({ key: row.key, note: '两边都改过，取值不同，这一条没动' })),
    resolved: reportOf(diff),
    dropped: remote.dropped,
    forced: force && incoming.length > 0,
    skipped: local.skipped,
  };
}

async function pull(ctx, where, settings, options) {
  const chosen = String((options && options.archive) || '').trim();
  if (chosen) return restore(ctx, where, settings, chosen, options);
  const include = includeOf(settings);
  const exclude = excludeOf(settings);
  const relay = relayOf(settings, options && options.signal);
  const key = keyOf(settings);
  const fetched = await relay.get(key);
  if (fetched.status === 404) throw new Error('中转站还没有快照：先在一台机器上上传');
  if (fetched.status >= 400) throw new Error('读取中转站失败: ' + fetched.status);
  const remoteDoc = state.parse(fetched.text);
  const remote = scope.filter(remoteDoc.facts, include, exclude);

  const local = await state.capture(ctx, where, include, exclude);
  const base = state.readBase(where.stateDir);
  const declined = base ? base.declined : {};
  const seen = scope.filter(base ? base.facts : {}, include, exclude).facts;
  const diff = planLib.compare(seen, local.facts, remote.facts, declined, { resolve: verdict.resolve });
  // Nothing synced here yet is not a conflict: there is no common ancestor to say
  // which side moved. A first pull adopts the relay, and leaves facts that only
  // exist here alone; a first push keeps its guard, because that one deletes.
  const first = base === null;
  const force = Boolean(options && options.force);
  const held = first ? [] : planLib.actionable(diff, 'conflict');
  // A clean local change is not a reason to stop. A pull takes only the rows the
  // relay moved, so this machine's own edit is not touched by one — and refusing
  // here turned a single edit into "nothing can be received until it is uploaded",
  // which is the machine-wide decision the per-row model exists to avoid. What a
  // pull must not do is record agreement on it, and it does not: the baseline is
  // the relay's copy, so the row comes back as an upload next time.
  const unsent = first ? [] : planLib.actionable(diff, 'push');

  // A forced pull settles every disagreement the only way a pull can — the relay
  // wins — including a fact this machine owes an upload for. Anything narrower
  // would report success and leave the difference exactly where it was.
  const taking = force
    ? diff.rows.filter((row) => row.action !== 'same')
    : diff.rows.filter((row) => row.action === 'pull' || (row.action === 'conflict' && first));
  // A held conflict is neither applied nor forgotten: the baseline keeps the
  // relay's copy, so the next comparison still says this machine owes a change.
  const pending = force ? [] : held;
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
  state.writeBase(where.stateDir, { createdAt: remoteDoc.createdAt, facts: agreed }, next);

  return {
    wrote: applied.applied.map((row) => row.key),
    removed,
    skipped: applied.skipped,
    failed,
    declined: next,
    pending: pending.map((row) => ({ key: row.key, note: '两边都改过，取值不同，这一条没动' })),
    unsent: force ? [] : unsent.map((row) => ({ key: row.key, note: '本机改过，还没有上传；这次拉取没有动它' })),
    resolved: reportOf(diff),
    dropped: remote.dropped,
    source: {
      machine: remoteDoc.machine,
      platform: remoteDoc.platform,
      dsh: remoteDoc.dsh,
      originProfile: remoteDoc.originProfile,
      createdAt: remoteDoc.createdAt,
    },
    forced: force && unsent.length + held.length > 0,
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

  const local = await state.capture(ctx, where, includeOf(settings), excludeOf(settings));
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

  // An archive written by an older version can carry kinds that no longer
  // travel. Restoring them would put back exactly what this machine stopped
  // syncing, so the scope decides here too.
  const carried = scope.filter(doc.facts, includeOf(settings), excludeOf(settings));
  const applied = await materializeLib.materialize(ctx, where, carried.facts);
  const failed = applied.failed.slice();

  // A file the archive does not carry is a file this machine did not have then.
  // Config and plugin facts have no removal — DSH has no delete for an override
  // — so those stay, and are reported rather than left to resurface as a diff.
  const removed = [];
  const kept = [];
  const agreed = Object.assign(Object.create(null), carried.facts);
  for (const row of applied.failed) delete agreed[row.key];
  for (const key of Object.keys(local.facts)) {
    if (Object.hasOwn(carried.facts, key)) continue;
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
    dropped: carried.dropped,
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

/**
 * Delete one archive by name, and hand back the list that is left.
 *
 * The list comes from the same PROPFIND a page would make next, so the picker
 * after a delete is the relay's answer rather than this machine's guess about
 * what the DELETE removed.
 */
async function removeArchive(settings, name, options) {
  const relay = relayOf(settings, options && options.signal);
  const prefix = prefixOf(settings);
  const removed = await archiveLib.remove(relay, prefix, String(name || '').trim());
  return { prefix, removed, keep: archiveLib.limitsOf(settings), rows: await archiveLib.list(relay, prefix) };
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

module.exports = { archives, keyOf, ping, prefixOf, pull, push, refusal, removeArchive, restore, status };
