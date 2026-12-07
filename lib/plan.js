'use strict';

/**
 * Three-way comparison at fact granularity: base (last synced), local, remote.
 *
 * One fact is one owner — a config entry, a plugin, a file — so a change to a
 * single entry never drags the rest of the profile with it, and a machine that
 * cannot represent a fact can decline it without blocking the others.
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
 * @param base Facts last synced with the relay.
 * @param local Facts this machine has now.
 * @param remote Facts the relay holds.
 * @param declined Facts this machine already rejected; they take no part.
 * @returns Rows with an action, and their counts.
 */
function compare(base, local, remote, declined) {
  const left = base || {};
  const middle = local || {};
  const right = remote || {};
  const keys = new Set([...Object.keys(left), ...Object.keys(middle), ...Object.keys(right)]);
  const rows = [];
  for (const key of [...keys].sort()) {
    if (declined && has(declined, key)) continue;
    const hasB = has(left, key);
    const hasL = has(middle, key);
    const hasR = has(right, key);
    let action;
    if (same(pick(middle, key), pick(right, key), hasL, hasR)) action = 'same';
    else if (same(pick(middle, key), pick(left, key), hasL, hasB)) action = 'pull';
    else if (same(pick(right, key), pick(left, key), hasR, hasB)) action = 'push';
    else action = 'conflict';
    rows.push({ key, action });
  }
  const counts = { same: 0, push: 0, pull: 0, conflict: 0 };
  for (const row of rows) counts[row.action] += 1;
  return { rows, counts };
}

function actionable(diff, action) {
  return diff.rows.filter((row) => row.action === action);
}

module.exports = { actionable, compare };
