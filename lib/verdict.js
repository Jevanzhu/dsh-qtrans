'use strict';

/**
 * Settling a disagreement from the values alone.
 *
 * Two machines on different versions of one plugin disagree about a fact, but
 * the fact carries its own order: `dsh-context@0.91.0` is newer than
 * `dsh-context@0.78.1` no matter when either was written, so the newer one wins
 * and the other machine follows without being asked. Nothing else in a snapshot
 * has that property — a configuration object and a text file have no order — so
 * everything else keeps waiting for a person.
 */

/** An exact registry spec: `name@1.2.3`, optionally with a pre-release or build tag. */
const EXACT = /^([^@\s]+)@(\d+)\.(\d+)\.(\d+)([-+][0-9A-Za-z.-]+)?$/;

/** The parts of an exact registry spec, or null for a git, tag or local one. */
function parse(spec) {
  const text = spec === undefined || spec === null ? '' : String(spec);
  const match = EXACT.exec(text);
  if (!match) return null;
  return {
    name: match[1],
    core: [Number(match[2]), Number(match[3]), Number(match[4])],
    // Build metadata carries no precedence; a pre-release ranks below its release.
    pre: match[5] && match[5].charAt(0) === '-' ? match[5].slice(1) : '',
  };
}

/**
 * Which of two parsed specs is newer.
 * @returns 1 for left, -1 for right, 0 for equal, null when the tags leave no order.
 */
function order(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left.core[index] !== right.core[index]) return left.core[index] < right.core[index] ? -1 : 1;
  }
  if (left.pre === right.pre) return 0;
  if (left.pre === '') return 1;
  if (right.pre === '') return -1;
  // Two different pre-releases of one version: dot-separated identifiers would
  // have to be compared one by one, and guessing is worse than waiting.
  return null;
}

function versionOf(parsed) {
  return parsed.core.join('.') + (parsed.pre ? '-' + parsed.pre : '');
}

/**
 * Decide one plugin fact, when both sides name the same package by exact version.
 * @param local This machine's value.
 * @param remote The relay's value.
 * @returns { action, note } or null when the versions cannot decide it.
 */
function plugins(local, remote) {
  if (!local || !remote) return null;
  const left = parse(local.spec);
  const right = parse(remote.spec);
  if (!left || !right || left.name !== right.name) return null;
  const ranked = order(left, right);
  if (ranked === null || ranked === 0) return null;
  return ranked > 0
    ? { action: 'push', note: '本机的 ' + versionOf(left) + ' 比中转站的 ' + versionOf(right) + ' 新' }
    : { action: 'pull', note: '中转站的 ' + versionOf(right) + ' 比本机的 ' + versionOf(left) + ' 新' };
}

/**
 * The resolver plan.compare consults before it calls a fact a conflict.
 * @param key Fact key.
 * @param local This machine's value.
 * @param remote The relay's value.
 * @returns { action, note } or null to fall back to the three-way rules.
 */
function resolve(key, local, remote) {
  if (String(key).indexOf('plugin:') !== 0) return null;
  return plugins(local, remote);
}

module.exports = { order, parse, plugins, resolve };
