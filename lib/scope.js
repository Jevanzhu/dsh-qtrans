'use strict';

/**
 * The fixed set of facts this plugin moves.
 *
 * Two configuration entries travel: the providers a person configured, and the
 * plugin market indexes they trust. Both answer "how this DSH reaches the outside
 * world", which is the same on every machine a person owns. Everything else — the
 * model a machine runs, permissions, presets, interface state, session logging —
 * answers "what this machine is", and each machine decides that from its own
 * environment, so it never becomes a fact here.
 *
 * Plugins travel as an inventory, never as an install: the relay carries the list,
 * and a person ticks which of them this machine should install.
 */

/** The only config entries whose values travel. */
const CONFIG_IDS = ['llm-pi-ai', 'plugin-market'];
const CONFIG_SET = new Set(CONFIG_IDS);

/** `link:`/`file:` specs, with the optional `name@` prefix a dependency spec carries. */
const LOCAL_SPEC = /^(?:[^@\s]+@)?(?:link|file):/i;

/** Whether a fact key names one of the two config entries. */
function isConfigKey(key) {
  const text = String(key);
  return text.indexOf('config:') === 0 && CONFIG_SET.has(text.slice('config:'.length));
}

/**
 * Keep the facts this plugin moves, and say what was left out.
 * @param facts Fact map, key to value.
 * @returns The kept facts and one { key, why } per dropped key.
 */
function filter(facts) {
  const kept = {};
  const dropped = [];
  for (const key of Object.keys(facts || {})) {
    if (isConfigKey(key)) kept[key] = facts[key];
    else dropped.push({ key, why: '不在同步范围' });
  }
  return { facts: kept, dropped };
}

/** A plugin value whose spec is a path only the machine that wrote it has. */
function isLocalSpec(value) {
  if (!value || typeof value !== 'object') return false;
  return LOCAL_SPEC.test(String(value.spec === undefined ? '' : value.spec));
}

module.exports = { CONFIG_IDS, CONFIG_SET, filter, isConfigKey, isLocalSpec };
