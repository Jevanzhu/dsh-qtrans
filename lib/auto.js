'use strict';

/**
 * Auto-save: publish this machine's own changes on a timer.
 *
 * It only ever publishes. A pull writes files and configuration here, and that
 * stays an act of a person, so this loop can leave a machine behind — it can
 * never change one. Two triggers share one lock: a cheap fingerprint catches a
 * change and then waits out a quiet period, so one edit is one upload, while a
 * slow comparison catches whatever the fingerprint cannot see.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { messageOf } = require('./errors.js');
const files = require('./files.js');
const homeLib = require('./home.js');

/**
 * Every number the page edits, as [default, min, max].
 *
 * Defaults sit at the cheap end of each range on purpose: this loop runs on a
 * timer whether or not anyone is watching, so the out-of-the-box setting is the
 * one that costs least — a stat walk every five minutes instead of every ten
 * seconds, one comparison a day instead of one every half hour. A person who
 * wants a change to arrive sooner lowers them in the panel.
 *
 * `timeoutSeconds` is the exception: it is not a frequency but a cap on how long
 * one upload may take, and lowering it only aborts uploads that would have
 * finished, which costs a retry rather than saving anything.
 */
const RANGES = {
  detectSeconds: [300, 5, 300],
  debounceSeconds: [600, 5, 600],
  intervalMinutes: [1440, 0, 1440],
  retrySeconds: [600, 10, 600],
  retryMaxSeconds: [3600, 60, 3600],
  timeoutSeconds: [120, 30, 600],
};

/** Files one fingerprint stats before it stops looking. */
const MAX_ENTRIES = 2000;

function clamp(value, fallback, min, max) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/**
 * The switch and the six numbers, clamped.
 *
 * settings.json is a text file a person can edit by hand, and this loop runs on
 * a timer: a zero here would mean a request per second, so every number has a
 * floor as well as a ceiling.
 */
function limitsOf(settings) {
  const block = settings && typeof settings.auto === 'object' ? settings.auto : {};
  const limits = { enabled: Boolean(block.enabled) };
  for (const key of Object.keys(RANGES)) {
    const row = RANGES[key];
    limits[key] = clamp(block[key], row[0], row[1], row[2]);
  }
  return limits;
}

/** JSON with its keys in one order, so two equal values hash the same. */
function stable(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
}

/** One line per file: path, size and mtime, without reading any content. */
function statTree(home, rel, out) {
  if (out.length >= MAX_ENTRIES) return;
  let entries;
  try {
    entries = fs.readdirSync(path.join(home, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= MAX_ENTRIES) return;
    const childRel = rel + '/' + entry.name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      statTree(home, childRel, out);
      continue;
    }
    try {
      const stat = fs.statSync(path.join(home, childRel));
      out.push(childRel + ':' + stat.size + ':' + Math.floor(stat.mtimeMs));
    } catch {
      /* a file that vanished mid-walk is not a change to publish */
    }
  }
}

/**
 * A cheap reading of everything a snapshot would carry.
 *
 * Same sources as the capture, minus the file contents: the config overrides,
 * the plugin inventory, and the size and mtime of every file fact. Reading the
 * 8 MiB of skill text every ten seconds would be a cost with no answer, while a
 * stat of the same tree tells the same story.
 * @returns One hash; equal hashes mean nothing worth publishing changed.
 */
async function fingerprint(ctx, where) {
  const parts = [];

  const editor = homeLib.service(ctx, 'configEditor');
  if (editor && typeof editor.configuration === 'function') {
    const rows = [];
    for (const item of editor.configuration()) {
      const options = (item && item.entry && item.entry.options) || {};
      if (!options.id) continue;
      rows.push(String(options.id) + '=' + stable(item.override));
    }
    parts.push('config|' + rows.sort().join('|'));
  }

  const manager = homeLib.service(ctx, 'pluginManager');
  if (manager && typeof manager.listBundles === 'function') {
    const rows = [];
    for (const row of await manager.listBundles()) {
      if (!row || !row.installed) continue;
      rows.push(String(row.name) + '=' + String(row.source || '') + '=' + Boolean(row.enabled));
    }
    parts.push('plugin|' + rows.sort().join('|'));
  }

  const tree = [];
  for (const name of files.INSTRUCTIONS) {
    try {
      const stat = fs.statSync(path.join(where.home, name));
      tree.push(name + ':' + stat.size + ':' + Math.floor(stat.mtimeMs));
    } catch {
      /* absent is normal, and its absence is already part of the tree */
    }
  }
  for (const group of files.GROUPS) statTree(where.home, group.dir, tree);
  parts.push('file|' + tree.sort().join('|'));

  return crypto.createHash('sha1').update(parts.join('\n')).digest('hex');
}

/**
 * The timer half, with its clock injected so a test can drive it.
 * @param options.settings Read fresh on every tick, so the page takes effect without a restart.
 * @param options.fingerprint Cheap reading of this machine's facts.
 * @param options.inspect Complete comparison, used by the slow trigger.
 * @param options.publish One upload; rejects when the relay is ahead of this machine.
 * @param options.clock now / setTimer / clearTimer.
 * @param options.log One line per outcome.
 */
function createLoop(options) {
  const clock = options.clock || {
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
  };
  const log = options.log || (() => {});
  const state = {
    enabled: false,
    seen: '',
    published: '',
    dirtyAt: 0,
    // A change made before this process started is still a change this machine
    // owes the relay. The fingerprint cannot tell it from "already uploaded", so
    // a restart leaves a debt that one full comparison settles.
    verifyAt: 0,
    lastCheck: 0,
    retryAt: 0,
    failures: 0,
    busy: false,
    note: '',
    timer: null,
    stopped: true,
  };

  function snapshot() {
    return {
      enabled: state.enabled,
      note: state.note,
      failures: state.failures,
      pending: state.dirtyAt > 0 || state.verifyAt > 0,
    };
  }

  async function publish(limits, why) {
    state.busy = true;
    try {
      const result = await options.publish(limits);
      state.failures = 0;
      state.retryAt = 0;
      state.dirtyAt = 0;
      state.verifyAt = 0;
      state.published = state.seen;
      state.lastCheck = clock.now();
      const how = why === 'interval' ? '定时比对后保存' : why === 'boot' ? '补传了开机前就有的改动' : '已自动保存';
      state.note = how + '，' + ((result && result.facts) || 0) + ' 条事实';
      log(state.note);
    } catch (error) {
      state.failures += 1;
      const wait = Math.min(limits.retryMaxSeconds, limits.retrySeconds * 2 ** (state.failures - 1));
      state.retryAt = clock.now() + wait * 1000;
      state.note = '自动保存失败，' + wait + ' 秒后重试：' + messageOf(error);
      log(state.note);
    } finally {
      state.busy = false;
    }
  }

  /** One look at the world. Exposed so a test can step the clock by hand. */
  async function tick() {
    const limits = limitsOf(options.settings());
    state.enabled = limits.enabled;
    if (!limits.enabled || state.busy) return;
    const now = clock.now();
    if (state.retryAt > now) return;

    const seen = await options.fingerprint();
    // The first look fixes a baseline: starting DSH is not a change. Taking the
    // baseline as confirmed is what loses a change made before startup — it was
    // made while nothing was watching, so the fingerprint of it is simply "the
    // state at boot" and never looks new. The baseline is therefore taken as
    // unconfirmed, and the comparison below settles it.
    if (!state.published) {
      state.published = seen;
      state.seen = seen;
      state.lastCheck = now;
      state.verifyAt = now;
    } else if (seen !== state.seen) {
      state.seen = seen;
      if (seen !== state.published) state.dirtyAt = now;
    }

    const quiet = limits.debounceSeconds * 1000;
    if (state.dirtyAt > 0 && state.seen !== state.published && now - state.dirtyAt >= quiet) {
      await publish(limits, 'change');
      return;
    }
    // A restart's unpaid change, settled the same careful way: wait out the quiet
    // period so plugin assembly is over, then let the diff decide. Uploading
    // unconditionally would publish a machine that owes nothing; not asking at all
    // would leave the edit unsent until the timer below comes round — which is now
    // a day.
    if (state.verifyAt > 0 && now - state.verifyAt >= quiet) {
      const counts = await options.inspect();
      // No answer is not "nothing owed": an unreachable relay leaves the question
      // open, so the debt stays and the next tick asks again.
      if (!counts) return;
      if (counts.push > 0) await publish(limits, 'boot');
      else state.verifyAt = 0;
    }
    if (limits.intervalMinutes > 0 && now - state.lastCheck >= limits.intervalMinutes * 60000) {
      state.lastCheck = now;
      const counts = await options.inspect();
      // Nothing of this machine's own is unsent, so there is nothing to publish.
      // The relay moving is the other direction, and that one waits for a person.
      if (counts && counts.push > 0) await publish(limits, 'interval');
    }
  }

  function schedule() {
    if (state.stopped) return;
    const limits = limitsOf(options.settings());
    const seconds = limits.enabled ? limits.detectSeconds : RANGES.detectSeconds[1] * 6;
    state.timer = clock.setTimer(run, Math.max(5, seconds) * 1000);
    if (state.timer && typeof state.timer.unref === 'function') state.timer.unref();
  }

  function run() {
    if (state.stopped) return;
    tick()
      .catch((error) => log('自动保存出错：' + messageOf(error)))
      .finally(schedule);
  }

  function stop() {
    state.stopped = true;
    if (state.timer) clock.clearTimer(state.timer);
    state.timer = null;
  }

  function start() {
    if (!state.stopped) return stop;
    state.stopped = false;
    schedule();
    return stop;
  }

  return { snapshot, start, stop, tick };
}

module.exports = { MAX_ENTRIES, RANGES, createLoop, fingerprint, limitsOf, stable };
