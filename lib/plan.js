'use strict';

/**
 * Three-way comparison at fact granularity: base (last synced), local, remote.
 *
 * One fact is one owner — here, one of the two shared config entries — so a
 * change to a single entry never drags the rest of the profile with it, and a
 * machine that cannot represent a fact can decline it without blocking the others.
 */

const { isDeepStrictEqual } = require('node:util');

function has(map, key) {
  return Object.hasOwn(map, key);
}

function pick(map, key) {
  return has(map, key) ? map[key] : undefined;
}

function same(a, b, hasA, hasB) {
  return hasA === hasB && (!hasA || isDeepStrictEqual(a, b));
}

/**
 * Classify every fact.
 *
 * A base that disagrees with the relay only says both sides moved; it cannot say
 * which value is better. So before a row is called a conflict, the resolver gets
 * a look at the two values themselves. A fact that carries its own order — a
 * plugin pinned to an exact version — is settled there and never reaches the
 * conflict count, which is what keeps two machines on different versions from
 * needing a person.
 * @param base Facts last synced with the relay.
 * @param local Facts this machine has now.
 * @param remote Facts the relay holds.
 * @param declined Facts this machine already rejected; they take no part.
 * @param options.resolve Optional (key, local, remote) => { action, note } or null.
 * @returns Rows with an action, and their counts.
 */
function compare(base, local, remote, declined, options) {
  const left = base || {};
  const middle = local || {};
  const right = remote || {};
  const resolve = options && typeof options.resolve === 'function' ? options.resolve : null;
  const keys = new Set([...Object.keys(left), ...Object.keys(middle), ...Object.keys(right)]);
  const rows = [];
  for (const key of [...keys].sort()) {
    if (declined && has(declined, key)) continue;
    const hasB = has(left, key);
    const hasL = has(middle, key);
    const hasR = has(right, key);
    const row = { key, action: 'same' };
    if (same(pick(middle, key), pick(right, key), hasL, hasR)) row.action = 'same';
    else {
      const verdict = resolve ? resolve(key, pick(middle, key), pick(right, key)) : null;
      if (verdict) {
        row.action = verdict.action;
        row.resolved = true;
        if (verdict.note) row.note = verdict.note;
      } else if (same(pick(middle, key), pick(left, key), hasL, hasB)) row.action = 'pull';
      else if (same(pick(right, key), pick(left, key), hasR, hasB)) row.action = 'push';
      else row.action = 'conflict';
    }
    rows.push(row);
  }
  const counts = { same: 0, push: 0, pull: 0, conflict: 0 };
  for (const row of rows) counts[row.action] += 1;
  return { rows, counts };
}

function actionable(diff, action) {
  return diff.rows.filter((row) => row.action === action);
}

module.exports = { actionable, compare };
