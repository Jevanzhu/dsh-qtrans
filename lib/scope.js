'use strict';

/**
 * Which facts travel, and which only look like they could.
 *
 * Three boundaries live here so they are drawn once, in one place.
 *
 * A group the settings page turned off travels in neither direction. Filtering
 * only what is captured would leave a disabled group free to be written back by
 * a pull, which is the opposite of what the switch says.
 *
 * A plugin spec that resolves to `link:` or `file:` names an absolute path on
 * one machine. No other machine can install it, so it is not a fact, whichever
 * side of the relay it turns up on — including the relay itself, where a copy
 * left by an older version would otherwise come back as a pull that must fail.
 *
 * A third-party bundle's settings describe how that plugin is set up here, not how
 * DSH is used; whether another machine should watch the same context window or log
 * the same events is a question for that plugin, and the target may not even have
 * it. Ownership decides, not a list of ids: a plugin installed tomorrow is covered
 * the day it arrives.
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

/** Package names owned by the shipped profile; `cordis:` rows are structural. */
const SHIPPED_ENTRY = /^(@deepseek-ai\/|cordis:)/;

/**
 * The two file facts, as the paths the target machine writes.
 *
 * A file fact is keyed by its path because that is what it is. Entries and
 * packages are names, not paths, so they keep a prefix that says which namespace
 * the name belongs to. The old prefixed spellings (`instruction:AGENTS.md`,
 * `skill:skills/x/SKILL.md`) are still recognised while being read, so a snapshot
 * or an archive written before this rule still lands.
 */
const INSTRUCTIONS = new Set(['AGENTS.md']);
const SKILL_DIR = 'skills';

/** The kind of a fact, from its key. */
function kindOf(key) {
  const text = String(key);
  if (text.indexOf('config:') === 0) return 'config';
  if (text.indexOf('plugin:') === 0) return 'plugin';
  if (text.indexOf('instruction:') === 0) return 'instruction';
  if (text.indexOf('skill:') === 0) return 'skill';
  if (INSTRUCTIONS.has(text)) return 'instruction';
  if (text.indexOf(SKILL_DIR + '/') === 0) return 'skill';
  return '';
}

/** The name inside a key: an entry id, a package name, or a file path. */
function nameOf(key) {
  const text = String(key);
  const at = text.indexOf(':');
  // A path key has no colon; a prefixed one carries its kind before the colon.
  if (at > 0 && kindOf(text) !== '') return text.slice(at + 1);
  return text;
}

/**
 * Whether the settings keep this fact on this machine.
 *
 * Unlike a group switch, this is not a rule about a kind: it is one fact this
 * machine does not share. It is neither read here nor compared, and a push
 * leaves the relay's copy for whoever still wants it.
 */
function stayedHome(exclude, key) {
  const list = exclude && exclude[kindOf(key)];
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.indexOf(nameOf(key)) >= 0;
}

/** Whether a switch is on. A switch the caller did not state is on, as in the defaults. */
function enabled(include, kind) {
  const flag = FLAGS[kind];
  return Boolean(flag) && !(include && include[flag] === false);
}

/**
 * Whether an entry belongs to a bundle outside the shipped profile.
 *
 * An entry with no name is treated as shipped: the name comes from the entry's own
 * options and a missing one is a broken row, not a third-party one.
 * @param name Package name recorded on the entry.
 * @returns True when the entry belongs to a third-party bundle.
 */
function isExternalEntry(name) {
  const text = String(name || '');
  return text !== '' && !SHIPPED_ENTRY.test(text);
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
function filter(facts, include, exclude) {
  const kept = {};
  const dropped = [];
  for (const key of Object.keys(facts || {})) {
    const kind = kindOf(key);
    if (!enabled(include, kind)) {
      dropped.push({ key, why: '这一类不在同步范围里' });
      continue;
    }
    if (stayedHome(exclude, key)) {
      dropped.push({ key, why: '按设置不同步这一条' });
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

module.exports = { FLAGS, INSTRUCTIONS, SKILL_DIR, enabled, filter, isExternalEntry, isLocalSpec, kindOf, nameOf, stayedHome };
