'use strict';

/**
 * Which facts travel, and which only look like they could.
 *
 * Two boundaries live here so they are drawn once, in one place.
 *
 * A group the settings page turned off travels in neither direction. Filtering
 * only what is captured would leave a disabled group free to be written back by
 * a pull, which is the opposite of what the switch says.
 *
 * A plugin spec that resolves to `link:` or `file:` names an absolute path on
 * one machine. No other machine can install it, so it is not a fact, whichever
 * side of the relay it turns up on — including the relay itself, where a copy
 * left by an older version would otherwise come back as a pull that must fail.
 */

/** Fact kind to the settings switch that carries it. */
const FLAGS = {
  config: 'config',
  plugin: 'plugins',
  instruction: 'instructions',
  skill: 'skills',
};

/** `link:`/`file:` specs, with the optional `name@` prefix a dependency spec carries. */
const LOCAL_SPEC = /^(?:[^@\s]+@)?(?:link|file):/i;

/** The kind of a fact: the part of its key before the first colon. */
function kindOf(key) {
  const text = String(key);
  const at = text.indexOf(':');
  return at < 0 ? '' : text.slice(0, at);
}

/** Whether a switch is on. A switch the caller did not state is on, as in the defaults. */
function enabled(include, kind) {
  const flag = FLAGS[kind];
  return Boolean(flag) && !(include && include[flag] === false);
}

/** A plugin value whose spec is a path only the machine that wrote it has. */
function isLocalSpec(value) {
  if (!value || typeof value !== 'object') return false;
  return LOCAL_SPEC.test(String(value.spec === undefined ? '' : value.spec));
}

/**
 * Keep the facts that can travel, and say what was left out.
 * @param facts Fact map, key to value.
 * @param include Group switches from settings.
 * @returns The kept facts and one { key, why } per dropped key.
 */
function filter(facts, include) {
  const kept = {};
  const dropped = [];
  for (const key of Object.keys(facts || {})) {
    const kind = kindOf(key);
    if (!enabled(include, kind)) {
      dropped.push({ key, why: '这一类不在同步范围里' });
      continue;
    }
    if (kind === 'plugin' && isLocalSpec(facts[key])) {
      dropped.push({ key, why: '本机路径，别的机器装不了' });
      continue;
    }
    kept[key] = facts[key];
  }
  return { facts: kept, dropped };
}

module.exports = { FLAGS, enabled, filter, isLocalSpec, kindOf };
