'use strict';

/**
 * Archives: a copy of every snapshot, kept on the relay for rollback.
 *
 * The live snapshot stays the only thing a pull reads by default — one truth,
 * no profile dimension. An archive is written beside it and read only when
 * someone asks for one, so "the relay now holds two truths" never becomes the
 * question. Restoring is a time machine, not a merge or a branch.
 */

const state = require('./state.js');

const DIR = 'archive';
const SUFFIX = '.json';

/** The separator between name segments; no segment is allowed to contain one. */
const SEP = '__';

/** What kind of snapshot a file holds: a plain push, or the state a restore replaced. */
const KINDS = ['push', 'pre-restore'];

const LIMITS = { perSlot: 5, total: 30 };
const MAX_SEGMENT = 40;

function clamp(value, fallback, min, max) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/** A name segment the relay takes, and one the name can be split on again. */
function segment(value, fallback) {
  const text = String(value === undefined || value === null ? '' : value)
    .trim()
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+/, '')
    .replace(/[.-]+$/, '')
    .slice(0, MAX_SEGMENT)
    .replace(/[.-]+$/, '');
  return text || fallback;
}

/**
 * 20261207T121503123Z — UTC, sortable as text, and free of the characters a URL
 * has to escape. Milliseconds are in: two pushes in one second are two archives.
 */
function stampOf(iso) {
  const date = iso ? new Date(iso) : new Date();
  const when = Number.isNaN(date.getTime()) ? new Date() : date;
  return when.toISOString().replace(/[-:]/g, '').replace('.', '');
}

/** The other way, for a page that has to show when an archive was taken. */
function timeOf(stamp) {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})?Z$/.exec(String(stamp || ''));
  if (!match) return null;
  const iso =
    match[1] + '-' + match[2] + '-' + match[3] + 'T' +
    match[4] + ':' + match[5] + ':' + match[6] + '.' + (match[7] || '000') + 'Z';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function dirOf(prefix) {
  return String(prefix || 'qtrans').replace(/\/+$/, '') + '/' + DIR;
}

function nameOf(doc, kind) {
  return [
    stampOf(doc && doc.createdAt),
    segment(doc && doc.machine, 'unknown'),
    segment(doc && doc.originProfile, 'unknown'),
    KINDS.includes(kind) ? kind : 'push',
  ].join(SEP) + SUFFIX;
}

/** Name back to its parts; null for anything this plugin did not write. */
function parseName(name) {
  const text = String(name || '');
  if (!text.endsWith(SUFFIX)) return null;
  const parts = text.slice(0, -SUFFIX.length).split(SEP);
  if (parts.length !== 4) return null;
  const at = timeOf(parts[0]);
  if (!at) return null;
  if (!KINDS.includes(parts[3])) return null;
  return { name: text, at, device: parts[1], profile: parts[2], kind: parts[3] };
}

/** A path for one archive, refusing anything that is not a name this module wrote. */
function pathOf(prefix, name) {
  const row = parseName(name);
  if (!row || row.name !== name) throw new Error('存档名不认识: ' + (name || '(空)'));
  return dirOf(prefix) + '/' + row.name;
}

/**
 * How many archives the relay keeps. Zero means none: an archive slot the user
 * turned off is not written at all, rather than written and immediately deleted.
 */
function limitsOf(settings) {
  const keep = (settings && settings.keep) || {};
  const perSlot = clamp(keep.perSlot, LIMITS.perSlot, 0, 50);
  const total = clamp(keep.total, LIMITS.total, 0, 200);
  return { perSlot, total };
}

/** Newest first; an unreachable or missing directory reads as empty. */
async function list(relay, prefix) {
  const found = await relay.propfind(dirOf(prefix));
  if (found.status === 404) return [];
  const rows = [];
  for (const entry of found.entries) {
    const row = parseName(entry.name);
    if (!row) continue;
    rows.push(Object.assign({}, row, { bytes: entry.bytes }));
  }
  rows.sort((a, b) => (a.at === b.at ? (a.name < b.name ? 1 : -1) : a.at < b.at ? 1 : -1));
  return rows;
}

async function read(relay, prefix, name) {
  const fetched = await relay.get(pathOf(prefix, name));
  if (fetched.status === 404) throw new Error('这个存档在中转站上没有了: ' + name);
  if (fetched.status >= 400) throw new Error('读取存档失败: ' + fetched.status);
  return state.parse(fetched.text);
}

/**
 * Delete one archive the user picked.
 *
 * This is the only verb here that destroys something, so it acts on a name this
 * module wrote and on nothing else: `pathOf` refuses everything else, which is
 * also what keeps a crafted name from turning a delete into one of the live
 * snapshot. The quota is not consulted — a person asking for one archive to go
 * is not the pruning rule.
 */
async function remove(relay, prefix, name) {
  const path = pathOf(prefix, name);
  const status = await relay.remove(path);
  if (status === 404) throw new Error('这个存档在中转站上没有了: ' + name);
  if (status >= 400) throw new Error('删除存档失败: ' + status);
  return name;
}

/** Write one archive; the name is returned so the caller can report where it went. */
async function write(relay, prefix, doc, kind) {
  const name = nameOf(doc, kind);
  await relay.ensureDir(dirOf(prefix));
  await relay.put(dirOf(prefix) + '/' + name, JSON.stringify(doc, null, 2));
  return name;
}

/** The quota slot one archive counts against: one device running one profile. */
function slotOf(row) {
  return row.device + SEP + row.profile + SEP + row.kind;
}

/**
 * Drop the archives over the quota.
 *
 * The per-slot pass is what the page explains; the total is the guard against a
 * directory full of devices none of them remembers.
 * @returns The names removed, and the ones the relay refused to delete.
 */
async function prune(relay, prefix, limits) {
  const rows = await list(relay, prefix);
  const slots = new Map();
  for (const row of rows) {
    const key = slotOf(row);
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push(row);
  }

  const wanted = [];
  for (const bucket of slots.values()) for (const row of bucket.slice(0, limits.perSlot)) wanted.push(row);
  wanted.sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? 1 : -1));
  const keep = new Set(wanted.slice(0, limits.total).map((row) => row.name));

  const removed = [];
  const failed = [];
  for (const row of rows) {
    if (keep.has(row.name)) continue;
    try {
      const status = await relay.remove(dirOf(prefix) + '/' + row.name);
      if (status >= 400 && status !== 404) throw new Error('HTTP ' + status);
      removed.push(row.name);
    } catch (error) {
      failed.push({ name: row.name, error: error && error.message ? String(error.message) : String(error) });
    }
  }
  return { removed, failed };
}

module.exports = { DIR, KINDS, LIMITS, dirOf, limitsOf, list, nameOf, parseName, pathOf, prune, read, remove, slotOf, stampOf, timeOf, write };
