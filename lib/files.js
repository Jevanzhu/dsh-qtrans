'use strict';

/**
 * The file half of the facts: the global instruction file and the skills.
 *
 * These are content the user wrote, not configuration to be re-derived for a
 * platform, so they travel as text and land as text. A configuration file is
 * never copied: the target writes that one itself, through the Host.
 */

const fs = require('node:fs');
const path = require('node:path');

const scope = require('./scope.js');

const MAX_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git', '.plugin-manager', 'sessions', 'attachments', 'storages', 'logs', 'backups']);
// The key of a file fact is the path the target machine writes, so a snapshot
// reads as a list of files. scope.js owns that vocabulary; this module only has
// to agree with it.
const INSTRUCTIONS = Array.from(scope.INSTRUCTIONS);
const GROUPS = [{ kind: 'skill', dir: scope.SKILL_DIR }];

/** Resolve inside the DSH home, or refuse: a snapshot must not write outside it. */
function inside(home, rel) {
  const root = path.resolve(home);
  const abs = path.resolve(root, rel);
  if (abs !== root && abs.indexOf(root + path.sep) !== 0) throw new Error('路径越界: ' + rel);
  return abs;
}

/**
 * Charge one file against the group's total budget.
 *
 * Every status refresh walks these directories on the Host's request thread, so
 * the whole group is bounded as well as each file. Past the ceiling the rest is
 * reported once and left out — never dropped silently.
 */
function charge(budget, skipped, size) {
  if (budget.left >= size) {
    budget.left -= size;
    return true;
  }
  if (!budget.exhausted) {
    budget.exhausted = true;
    skipped.push('文件事实超过 ' + Math.round(MAX_TOTAL_BYTES / 1048576) + ' MiB 总量上限，后面的没有读');
  }
  return false;
}

function walk(home, rel, facts, skipped, budget) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(home, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const childRel = rel + '/' + entry.name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(home, childRel, facts, skipped, budget);
      continue;
    }
    if (!entry.isFile()) continue;
    const abs = path.join(home, childRel);
    const size = fs.statSync(abs).size;
    if (size > MAX_BYTES) {
      skipped.push(childRel + ' 超过 1 MiB');
      continue;
    }
    if (!charge(budget, skipped, size)) return;
    facts[childRel] = fs.readFileSync(abs, 'utf8');
  }
}

/**
 * Read the file facts a snapshot carries.
 * @param home DSH home.
 * @param include Group switches from settings.
 * @param skipped Collector for files left out, so nothing disappears silently.
 * @returns Fact map keyed by kind and path.
 */
function capture(home, include, skipped) {
  const facts = {};
  const budget = { left: MAX_TOTAL_BYTES, exhausted: false };
  if (scope.enabled(include, 'instruction')) {
    for (const name of INSTRUCTIONS) {
      const abs = path.join(home, name);
      try {
        const size = fs.statSync(abs).size;
        if (size > MAX_BYTES) {
          skipped.push(name + ' 超过 1 MiB');
          continue;
        }
        if (!charge(budget, skipped, size)) continue;
        facts[name] = fs.readFileSync(abs, 'utf8');
      } catch {
        /* absent is normal */
      }
    }
  }
  for (const group of GROUPS) {
    if (!scope.enabled(include, group.kind)) continue;
    walk(home, group.dir, facts, skipped, budget);
  }
  return facts;
}

function writeText(home, rel, text) {
  const abs = inside(home, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, 'utf8');
  return abs;
}

function removeFile(home, rel) {
  const abs = inside(home, rel);
  if (!fs.existsSync(abs)) return false;
  fs.unlinkSync(abs);
  return true;
}

function isFileKey(key) {
  const kind = scope.kindOf(key);
  return kind === 'skill' || kind === 'instruction';
}

/** The path a file fact lands at, whether the key is a path or the old spelling. */
function relOf(key) {
  const text = String(key);
  const at = text.indexOf(':');
  const kind = scope.kindOf(text);
  return at > 0 && (kind === 'instruction' || kind === 'skill') ? text.slice(at + 1) : text;
}

module.exports = {
  GROUPS,
  INSTRUCTIONS,
  MAX_BYTES,
  MAX_TOTAL_BYTES,
  SKIP_DIRS,
  capture,
  inside,
  isFileKey,
  relOf,
  removeFile,
  writeText,
};
