'use strict';

/**
 * Updating this plugin, and only this plugin, when it was installed from a Git
 * repository.
 *
 * No registry is involved. A pinned install goes through the Host's updateBundle,
 * which verifies the new commit and rolls back on failure. An install that names
 * only the repository has no commit to compare against, so it is reinstalled at
 * the commit whose manifest version is higher, with the Host's expected check
 * undoing the run if another version lands.
 */

const homeLib = require('./home.js');

const SELF = require('../package.json').name;

const COMMIT = /^[0-9a-f]{40}$/i;
const SEMVER = /^\d+\.\d+\.\d+(?:[-+].*)?$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function messageOf(error) {
  if (!error) return '未知错误';
  return error.message ? String(error.message) : String(error);
}

/**
 * A saved Git dependency spec: repository, the commit or ref it names, and the
 * directory inside it. A spec with no fragment is legal — pnpm takes the default
 * branch — and reports an empty ref.
 * @param source A saved spec, such as `github:owner/repo#<sha>&path:/plugin`.
 * @returns The parts, or null for a spec that is not a GitHub repository.
 */
function parse(source) {
  const text = String(source || '').trim();
  const hash = text.indexOf('#');
  const base = hash === -1 ? text : text.slice(0, hash);
  const repo = base
    .replace(/^github:/i, '')
    .replace(/^git\+/, '')
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/, '');
  if (!REPO.test(repo)) return null;
  const parts = hash === -1 ? [] : text.slice(hash + 1).split('&');
  const paths = parts.filter((part) => part.startsWith('path:'));
  const refs = parts.filter((part) => !part.startsWith('path:'));
  // Two directories or two refs name no single place to install from.
  if (paths.length > 1 || refs.length > 1) return null;
  const dir = paths.length === 1 ? paths[0].slice('path:'.length).replace(/^\/+|\/+$/g, '') : '';
  const ref = refs.length === 1 ? refs[0] : '';
  const pinned = COMMIT.test(ref);
  return { repo, commit: pinned ? ref.toLowerCase() : '', ref: pinned ? '' : ref, path: dir };
}

/** The spec that pins a repository directory to one commit. */
function specOf(repo, commit, dir) {
  return 'github:' + repo + '#' + commit + (dir ? '&path:/' + dir : '');
}

function token() {
  return String(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
}

/** How long one request to GitHub may take before the check calls it unreachable. */
const TIMEOUT_MS = 20000;

/**
 * One request to GitHub, with the two failures worth naming.
 *
 * A timeout and a spent rate limit are how this check fails in practice, and
 * both arrive as something nobody can act on: an English abort message, or a
 * bare `HTTP 403`. They are named here once, so every caller says the same thing.
 * @param options Optional `fetch`, for tests.
 */
async function get(url, accept, options) {
  const doFetch = (options && options.fetch) || fetch;
  const headers = { 'user-agent': 'dsh-qtrans', accept: accept || 'application/json' };
  const value = token();
  if (value) headers.authorization = 'Bearer ' + value;
  let response;
  try {
    response = await doFetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new Error('请求超时（' + TIMEOUT_MS / 1000 + ' 秒）');
    }
    throw error;
  }
  if (!response.ok) {
    // Unauthenticated GitHub answers 60 requests an hour per address. Running out
    // is common enough to name, because the remedy is a token.
    if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
      throw new Error('GitHub 每小时 60 次的限额用完了，设置 GITHUB_TOKEN 可提高');
    }
    throw new Error('HTTP ' + response.status);
  }
  return response;
}

/**
 * The commit the repository's default branch points at.
 * @param repo `owner/name` on GitHub.
 */
async function headOf(repo, options) {
  const response = await get('https://api.github.com/repos/' + repo + '/commits?per_page=1', undefined, options);
  const list = await response.json();
  const sha = Array.isArray(list) && list[0] ? String(list[0].sha || '') : '';
  if (!COMMIT.test(sha)) throw new Error('GitHub 没有返回提交');
  return sha.toLowerCase();
}

/**
 * The manifest of one commit, optionally inside a subdirectory.
 *
 * Read through the contents API — the host `headOf` already needs — rather than
 * raw.githubusercontent.com. That raw host is a second dependency and a second
 * way to fail: where it is blocked or throttled, a check that already reached
 * the API dies on a request that was never the point.
 * @param repo `owner/name` on GitHub.
 * @param commit Full commit.
 * @param dir Directory that holds the package, empty for the repository root.
 * @param options Optional `fetch`, for tests.
 */
async function manifestOf(repo, commit, dir, options) {
  const prefix = dir
    ? dir
        .replace(/^\/+|\/+$/g, '')
        .split('/')
        .map(encodeURIComponent)
        .join('/') + '/'
    : '';
  const url = 'https://api.github.com/repos/' + repo + '/contents/' + prefix + 'package.json?ref=' + commit;
  let text;
  try {
    const file = await (await get(url, 'application/vnd.github+json', options)).json();
    // A file over a megabyte comes back with no content at all; this one never is.
    if (!file || file.encoding !== 'base64' || typeof file.content !== 'string') throw new Error('接口没有返回文件内容');
    text = Buffer.from(file.content.replace(/\s+/g, ''), 'base64').toString('utf8');
  } catch (error) {
    throw new Error('读不到那个提交的 package.json：' + messageOf(error));
  }
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Error('那个提交的 package.json 不是合法 JSON');
  }
  if (!manifest || typeof manifest !== 'object') throw new Error('package.json 不是一个对象');
  const name = String(manifest.name || '');
  const version = String(manifest.version || '');
  if (!name || !version) throw new Error('package.json 缺少 name 或 version');
  return { name, version };
}

function compareVersion(left, right) {
  const cut = (value) =>
    String(value)
      .split('-')[0]
      .split('.')
      .map((part) => Number(part) || 0);
  const a = cut(left);
  const b = cut(right);
  for (let index = 0; index < 3; index += 1) {
    const delta = (a[index] || 0) - (b[index] || 0);
    if (delta !== 0) return delta > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * The installed copy of this plugin, when its saved spec names a GitHub repository.
 *
 * DSH itself only offers `update: 'git'` for a spec pinned to a commit, so an
 * install that names just the repository is invisible to the Host's own update
 * path — and that is the install form this plugin documents.
 *
 * No other plugin is a candidate: their versions, their release checks and their
 * rollback rules belong to them, and this plugin has no business installing a
 * commit on their behalf.
 */
async function candidates(ctx) {
  const manager = homeLib.service(ctx, 'pluginManager');
  if (!manager || typeof manager.listBundles !== 'function') {
    throw new Error('当前 DSH 没有 pluginManager 服务，无法检查插件更新');
  }
  const rows = [];
  for (const row of await manager.listBundles()) {
    if (!row || !row.installed || !row.source) continue;
    if (String(row.name) !== SELF) continue;
    const parsed = parse(row.source);
    if (!parsed) continue;
    rows.push({
      name: String(row.name),
      from: String(row.version || ''),
      enabled: Boolean(row.enabled),
      source: String(row.source),
      pinned: Boolean(parsed.commit),
      ...parsed,
    });
  }
  return rows;
}

/**
 * Ask this plugin's repository whether a newer version is on its default branch.
 * @param ctx Host plugin context.
 * @param options Optional `head` and `manifest` resolvers, for tests.
 * @returns One row per plugin: status, versions, and the reason when it could not be checked.
 */
async function check(ctx, options) {
  const settings = options || {};
  const head = settings.head || ((repo) => headOf(repo, settings));
  const manifest = settings.manifest || ((repo, commit, dir) => manifestOf(repo, commit, dir, settings));
  const rows = await candidates(ctx);
  return Promise.all(
    rows.map(async (row) => {
      const entry = {
        name: row.name,
        from: row.from,
        commit: row.commit,
        spec: row.source,
        repo: row.repo,
        path: row.path,
        pinned: row.pinned,
        enabled: row.enabled,
      };
      try {
        const latest = String(await head(row.repo)).toLowerCase();
        entry.latest = latest;
        if (row.commit && latest === row.commit) {
          entry.status = 'current';
          return entry;
        }
        const pkg = await manifest(row.repo, latest, row.path);
        entry.version = pkg.version;
        if (pkg.name !== row.name) {
          entry.status = 'mismatch';
          entry.error = '仓库的这个目录现在叫 ' + pkg.name;
          return entry;
        }
        if (!SEMVER.test(pkg.version)) {
          entry.status = 'bad-version';
          entry.error = '那个提交的版本号不是 semver：' + pkg.version;
          return entry;
        }
        const order = compareVersion(pkg.version, row.from);
        if (order === 0) {
          // A pinned install still has a new commit to install; DSH refuses a
          // same-version update, so it is reported rather than attempted.
          if (row.pinned) {
            entry.status = 'same-version';
            entry.error = '新提交仍声明 ' + pkg.version + '，DSH 只接受更高的版本号';
          } else {
            entry.status = 'current';
          }
          return entry;
        }
        if (order < 0) {
          entry.status = 'older';
          entry.error = '默认分支声明 ' + pkg.version + '，低于已装的 ' + row.from;
          return entry;
        }
        entry.status = 'behind';
        return entry;
      } catch (error) {
        entry.status = 'unreachable';
        entry.error = messageOf(error);
        return entry;
      }
    })
  );
}

function failureOf(result) {
  const error = result.error || {};
  const code = String(error.code || '');
  if (code === 'already-installed') return '热重载下不能覆盖已安装的插件，请先在插件页卸载再添加';
  return String(error.diagnostic || code || '更新失败');
}

/** A pinned install: the Host verifies the commit and rolls back on failure. */
async function viaUpdate(manager, row, spec) {
  const outcome = (await manager.updateBundle(row.name, row.version, { spec })) || {};
  const result = outcome.result || {};
  if (result.application === 'failed' || result.application === 'cancelled') {
    return { name: row.name, ok: false, error: failureOf(result) };
  }
  return { name: row.name, ok: true, from: row.from, to: row.version, commit: row.latest };
}

/**
 * An install that names only the repository: there is no commit to replace, so the
 * package is installed again over itself at the pinned spec. The expected package
 * and version make the Host undo the run if anything else lands.
 */
async function viaInstall(manager, row, spec) {
  if (typeof manager.installBundle !== 'function') return { name: row.name, ok: false, error: '当前 DSH 不支持重新安装' };
  const result =
    (await manager.installBundle(spec, {
      saveExact: true,
      enabled: row.enabled,
      expected: { name: row.name, version: row.version },
    })) || {};
  if (result.application === 'failed' || result.application === 'cancelled') {
    return { name: row.name, ok: false, error: failureOf(result) };
  }
  return { name: row.name, ok: true, from: row.from, to: row.version, commit: row.latest, reinstalled: true };
}

/**
 * Replace the installed copy if it is behind.
 * @param ctx Host plugin context.
 * @param rows Result of `check`.
 * @returns What the Host did with the update.
 */
async function apply(ctx, rows) {
  const manager = homeLib.service(ctx, 'pluginManager');
  if (!manager || (typeof manager.updateBundle !== 'function' && typeof manager.installBundle !== 'function')) {
    throw new Error('当前 DSH 不支持插件更新');
  }
  const done = [];
  for (const row of rows || []) {
    if (row.status !== 'behind') continue;
    const spec = specOf(row.repo, row.latest, row.path);
    try {
      const result = row.pinned ? await viaUpdate(manager, row, spec) : await viaInstall(manager, row, spec);
      done.push(result);
    } catch (error) {
      done.push({ name: row.name, ok: false, error: messageOf(error) });
    }
  }
  return done;
}

/**
 * Check, and optionally update.
 * @param ctx Host plugin context.
 * @param options `apply` plus the resolvers `check` accepts.
 */
async function update(ctx, options) {
  const settings = options || {};
  const rows = await check(ctx, settings);
  const applied = settings.apply ? await apply(ctx, rows) : [];
  return { rows, applied };
}

module.exports = { apply, check, headOf, manifestOf, parse, specOf, update };
