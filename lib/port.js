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

/** Whether two plugin lists describe the same catalog. */
function samePlugins(left, right) {
  const one = (left || []).map((row) => String(row.name) + '=' + String(row.spec) + '=' + Boolean(row.enabled));
  const two = (right || []).map((row) => String(row.name) + '=' + String(row.spec) + '=' + Boolean(row.enabled));
  if (one.length !== two.length) return false;
  return one.every((value, index) => value === two[index]);
}

/**
 * What the relay publishes, newest spec per name.
 *
 * The catalog is a union, not a replacement: one machine's list should not erase
 * what another machine offered. When the same package is on both sides with
 * different specs, the higher version wins, which is the same order a plugin
 * disagreement used to be settled by.
 */
function mergeCatalog(localRows, remoteRows) {
  const byName = new Map();
  for (const row of remoteRows || []) {
    if (!row || !row.name) continue;
    byName.set(String(row.name), { name: String(row.name), spec: String(row.spec || ''), enabled: Boolean(row.enabled) });
  }
  for (const row of localRows || []) {
    if (!row || !row.name) continue;
    const other = byName.get(String(row.name));
    if (other && other.spec !== String(row.spec || '')) {
      const ranked = verdict.plugins({ spec: row.spec }, { spec: other.spec });
      if (ranked && ranked.action === 'pull') continue;
    }
    byName.set(String(row.name), { name: String(row.name), spec: String(row.spec || ''), enabled: Boolean(row.enabled) });
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * What the catalog offers against what this machine has.
 * @returns Rows for the page, and how many exist in each state.
 */
function comparePlugins(localRows, remoteRows) {
  const local = new Map((localRows || []).map((row) => [String(row.name), row]));
  const remote = new Map((remoteRows || []).map((row) => [String(row.name), row]));
  const names = [...new Set([...remote.keys(), ...local.keys()])].sort();
  const rows = [];
  for (const name of names) {
    const here = local.get(name) || null;
    const there = remote.get(name) || null;
    if (!there) {
      rows.push({ name, spec: String(here.spec), enabled: Boolean(here.enabled), state: 'local' });
      continue;
    }
    const watch = { name, spec: String(there.spec || ''), enabled: Boolean(there.enabled) };
    if (scope.isLocalSpec(watch)) {
      rows.push(Object.assign(watch, { state: 'blocked' }));
      continue;
    }
    if (!here) {
      rows.push(Object.assign(watch, { state: 'install' }));
      continue;
    }
    if (String(here.spec) === watch.spec) {
      if (Boolean(here.enabled) === watch.enabled) rows.push(Object.assign(watch, { state: 'same' }));
      else rows.push(Object.assign(watch, { state: 'switch', localEnabled: Boolean(here.enabled) }));
    } else {
      rows.push(Object.assign(watch, { state: 'update', localSpec: String(here.spec) }));
    }
  }
  const counts = { same: 0, install: 0, update: 0, switch: 0, local: 0, blocked: 0 };
  for (const row of rows) counts[row.state] += 1;
  return { rows, counts, total: rows.length };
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
 * @returns Facts counts, the remote header, the diff, and the plugin catalog comparison.
 */
async function status(ctx, where, settings, options) {
  const local = await state.capture(ctx, where);
  const base = state.readBase(where.stateDir);
  let remote = null;
  let remoteFacts = {};
  let outOfScope = [];
  let remoteError = '';
  try {
    const fetched = await relayOf(settings, options && options.signal).get(keyOf(settings));
    if (fetched.status === 200) {
      remote = state.parse(fetched.text);
      const narrowed = scope.filter(remote.facts);
      remoteFacts = narrowed.facts;
      outOfScope = narrowed.dropped;
    }
  } catch (error) {
    remoteError = error && error.message ? String(error.message) : String(error);
  }

  const seen = scope.filter(base ? base.facts : {}).facts;
  const diff = remoteError ? null : planLib.compare(seen, local.facts, remoteFacts, base ? base.declined : {});

  return {
    local: { facts: state.count(local.facts), skipped: local.skipped, configs: local.configs, plugins: local.plugins },
    remote: remote
      ? {
          createdAt: remote.createdAt,
          machine: remote.machine,
          platform: remote.platform,
          dsh: remote.dsh,
          originProfile: remote.originProfile,
          facts: state.count(remoteFacts),
          plugins: (remote.plugins || []).length,
          outOfScope: outOfScope.length,
        }
      : null,
    baseAt: base ? base.createdAt : null,
    key: keyOf(settings),
    diff: diff ? summarize(diff) : null,
    plugins: remote ? comparePlugins(local.plugins, remote.plugins) : null,
    remoteError,
  };
}

async function push(ctx, where, settings, options) {
  const relay = relayOf(settings, options && options.signal);
  const key = keyOf(settings);
  const local = await state.capture(ctx, where);
  const base = state.readBase(where.stateDir);

  const fetched = await relay.get(key);
  if (fetched.status >= 400 && fetched.status !== 404) throw new Error('读取中转站失败: ' + fetched.status);
  const remoteDoc = fetched.status === 200 ? state.parse(fetched.text) : null;
  const remote = scope.filter(remoteDoc ? remoteDoc.facts : {});
  const seen = scope.filter(base ? base.facts : {}).facts;

  const diff = planLib.compare(seen, local.facts, remote.facts, base ? base.declined : {});
  const force = Boolean(options && options.force);
  const incoming = planLib.actionable(diff, 'pull');
  const held = planLib.actionable(diff, 'conflict');
  if (incoming.length > 0 && !force) {
    throw new Error(refusal('上传', incoming, '中转站有本机没见过的改动', held));
  }

  // What lands on the relay is the diff, not this machine: a fact the comparison
  // gave to the relay is published as the relay has it, and a held one is left
  // where it is. An upload must never move a value backwards.
  const facts = {};
  for (const row of diff.rows) {
    const source = force || row.action === 'push' || row.action === 'same' ? local.facts : remote.facts;
    if (Object.hasOwn(source, row.key)) facts[row.key] = source[row.key];
  }
  // Facts an older version published in a kind this version no longer moves stay
  // where they are. Dropping them here would read to that older machine as "the
  // relay removed these", and its pull would then delete local files.
  if (remoteDoc) {
    for (const key of Object.keys(remoteDoc.facts)) {
      if (!scope.isConfigKey(key)) facts[key] = remoteDoc.facts[key];
    }
  }
  const managed = Object.keys(facts).filter((key) => scope.isConfigKey(key)).length;
  const plugins = mergeCatalog(local.plugins, remoteDoc ? remoteDoc.plugins : []);
  const doc = state.surface(Object.assign({}, local, { facts, plugins }));

  // A write that would only move the relay's timestamp is not a publish: the
  // facts and the catalog are already there.
  const unchanged = remoteDoc !== null && sameFacts(remoteDoc.facts, facts) && samePlugins(remoteDoc.plugins, plugins);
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
    facts: managed,
    plugins: plugins.length,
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
  const relay = relayOf(settings, options && options.signal);
  const key = keyOf(settings);

  const fetched = await relay.get(key);
  if (fetched.status === 404) throw new Error('中转站还没有快照：先在一台机器上上传');
  if (fetched.status >= 400) throw new Error('读取中转站失败: ' + fetched.status);
  const remoteDoc = state.parse(fetched.text);
  const remote = scope.filter(remoteDoc.facts);

  const local = await state.capture(ctx, where);
  const base = state.readBase(where.stateDir);
  const declined = base ? base.declined : {};
  const seen = scope.filter(base ? base.facts : {}).facts;
  const diff = planLib.compare(seen, local.facts, remote.facts, declined);
  // Nothing synced here yet is not a conflict: there is no common ancestor to say
  // which side moved. A first pull adopts the relay, and leaves facts that only
  // exist here alone.
  const first = base === null;
  const force = Boolean(options && options.force);
  const held = first ? [] : planLib.actionable(diff, 'conflict');
  const unsent = first ? [] : planLib.actionable(diff, 'push');

  const taking = force
    ? diff.rows.filter((row) => row.action !== 'same')
    : diff.rows.filter((row) => row.action === 'pull' || (row.action === 'conflict' && first));
  const pending = force ? [] : held;
  const facts = {};
  const gone = [];
  for (const row of taking) {
    if (Object.hasOwn(remote.facts, row.key)) facts[row.key] = remote.facts[row.key];
    else gone.push(row.key);
  }

  const applied = await materializeLib.materialize(ctx, where, facts);
  const failed = applied.failed.slice();
  const agreed = Object.assign(Object.create(null), remote.facts);
  for (const row of applied.failed) delete agreed[row.key];
  // A declined fact is not agreement: keeping it in the baseline would make the
  // next comparison read a value this machine never wrote.
  for (const row of applied.skipped) if (row.reason !== 'same') delete agreed[row.key];
  // DSH has no delete for a config override, so a relay-side removal cannot be
  // carried out here. The value stays, is reported, and comes back as an upload.
  const kept = gone.filter((key) => Object.hasOwn(local.facts, key));

  const next = {};
  const previous = base ? base.declined || {} : {};
  for (const name of Object.keys(previous)) if (Object.hasOwn(remote.facts, name)) next[name] = previous[name];
  for (const row of applied.skipped) if (row.reason !== 'same') next[row.key] = row.reason;
  state.writeBase(where.stateDir, { createdAt: remoteDoc.createdAt, facts: agreed }, next);

  return {
    wrote: applied.applied.map((row) => row.key),
    removed: [],
    kept,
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
 * Install what a person picked from the relay's plugin catalog.
 *
 * Every name comes from the relay document, never from the request body: the
 * page chooses, the relay supplies the spec, and each refusal is reported per name.
 */
async function install(ctx, settings, names, options) {
  const relay = relayOf(settings, options && options.signal);
  const fetched = await relay.get(keyOf(settings));
  if (fetched.status === 404) throw new Error('中转站还没有快照：先在一台机器上上传');
  if (fetched.status >= 400) throw new Error('读取中转站失败: ' + fetched.status);
  const doc = state.parse(fetched.text);
  const catalog = new Map((doc.plugins || []).map((row) => [String(row.name), row]));
  const wanted = [...new Set((Array.isArray(names) ? names : []).map((name) => String(name).trim()).filter(Boolean))];
  const results = [];
  for (const name of wanted) {
    const row = catalog.get(name);
    if (!row) {
      results.push({ name, ok: false, error: '中转站清单里没有这个插件' });
      continue;
    }
    if (scope.isLocalSpec(row)) {
      results.push({ name, ok: false, error: '清单里这条是本机路径，装不了' });
      continue;
    }
    try {
      const outcome = await materializeLib.installPlugin(ctx, row);
      results.push({ name, ok: true, status: outcome.status });
    } catch (error) {
      results.push({ name, ok: false, error: messageOf(error) });
    }
  }
  return { results };
}

/**
 * Put this machine back on one archived snapshot.
 *
 * A restore is a time machine, not a merge: the archive wins outright and no
 * conflict gate stands in the way, because picking one was the decision. What
 * that costs is exactly what the local copy is for, so this machine's own facts
 * are archived before anything is written. Plugins are never installed by a
 * restore: only the two shared config entries travel.
 */
async function restore(ctx, where, settings, name, options) {
  const relay = relayOf(settings, options && options.signal);
  const prefix = prefixOf(settings);
  const doc = await archiveLib.read(relay, prefix, name);

  const local = await state.capture(ctx, where);
  const warnings = [];
  let safety = '';
  const limits = archiveLib.limitsOf(settings);
  if (limits.perSlot > 0 && limits.total > 0) {
    try {
      safety = await archiveLib.write(relay, prefix, state.surface(local), 'pre-restore');
    } catch (error) {
      warnings.push('恢复前的状态没存成: ' + messageOf(error));
    }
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

  const carried = scope.filter(doc.facts);
  const applied = await materializeLib.materialize(ctx, where, carried.facts);
  const failed = applied.failed.slice();
  const agreed = Object.assign(Object.create(null), carried.facts);
  for (const row of applied.failed) delete agreed[row.key];
  for (const row of applied.skipped) if (row.reason !== 'same') delete agreed[row.key];
  const kept = Object.keys(local.facts).filter((key) => !Object.hasOwn(carried.facts, key));

  const next = {};
  for (const row of applied.skipped) if (row.reason !== 'same') next[row.key] = row.reason;
  state.writeBase(where.stateDir, { createdAt: doc.createdAt, facts: agreed }, next);

  return {
    restored: true,
    archive: name,
    safety,
    warnings,
    kept,
    wrote: applied.applied.map((row) => row.key),
    removed: [],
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

module.exports = { archives, comparePlugins, install, keyOf, ping, prefixOf, pull, push, refusal, removeArchive, restore, status };
