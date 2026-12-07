'use strict';

/**
 * Where this installation lives: the DSH home, the booted profile, and the
 * directory this plugin owns inside that home for settings and the last synced
 * state.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_PROFILE = 'web';

/** Homes whose legacy sibling has already been looked for, so status calls stay cheap. */
const ADOPTED = new Set();

function expandTilde(value) {
  return String(value).replace(/^~(?=$|[\\/])/, os.homedir());
}

/**
 * A Host service this plugin treats as optional; undefined when absent.
 *
 * Neither read may escape. `ctx.get` is the unchecked path, and the property
 * form throws inside Cordis for a service the plugin did not inject — "cannot
 * get property \"x\" without inject" — which would take the whole status line
 * down instead of skipping that group of facts.
 */
function service(ctx, name) {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') {
    try {
      const resolved = ctx.get(name);
      if (resolved !== undefined) return resolved;
    } catch {
      /* a context that refuses this name has no such service */
    }
  }
  try {
    const direct = ctx[name];
    if (direct !== undefined) return direct;
  } catch {
    /* an injected-only property throws instead of answering undefined */
  }
  return undefined;
}

function homeOf(ctx) {
  const provided = service(ctx, 'profileContext');
  if (provided && provided.home) return path.resolve(provided.home);
  const fromEnv = String(process.env.DSH_HOME || '').trim();
  if (fromEnv) return path.resolve(expandTilde(fromEnv));
  return path.join(os.homedir(), '.dsh');
}

function profileFromArgv(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--profile' && argv[i + 1]) return argv[i + 1];
    if (argv[i].indexOf('--profile=') === 0) return argv[i].slice('--profile='.length);
  }
  return '';
}

function profileOf(ctx, home) {
  const provided = service(ctx, 'profileContext');
  const name = (provided && provided.name) || profileFromArgv(process.argv) || process.env.DSH_PROFILE || DEFAULT_PROFILE;
  const dir = (provided && provided.dir) || path.join(home, 'profiles', name);
  return { name, dir };
}

/**
 * ~/.dsh/qtrans: inside the home the user already looks in, and outside every
 * group a snapshot walks — the file facts read skills/ and .agent-presets/ by
 * name, so this directory never rides a snapshot.
 */
function stateDirOf(home) {
  return path.join(home, 'qtrans');
}

/** Where versions before this one kept it: beside the home, not in it. */
function legacyStateDirOf(home) {
  return path.join(path.dirname(home), '.dsh-qtrans');
}

/**
 * Move a directory an earlier version left beside the DSH home into the home.
 *
 * The answer is cached per home for the life of the process: adoption is an
 * upgrade step, and every settings route builds a context. A home that already
 * holds anything of ours wins, which also means a machine that downgrades and
 * upgrades again keeps the newer files; a rename that fails is retried on the
 * next call rather than cached as "nothing to do".
 */
function adoptLegacyStateDir(home, stateDir) {
  if (ADOPTED.has(home)) return stateDir;
  const legacy = legacyStateDirOf(home);
  try {
    if (!fs.existsSync(legacy)) {
      ADOPTED.add(home);
      return stateDir;
    }
    if (fs.existsSync(stateDir) && fs.readdirSync(stateDir).length > 0) {
      ADOPTED.add(home);
      return stateDir;
    }
    fs.renameSync(legacy, stateDir);
    ADOPTED.add(home);
  } catch {
    /* a directory we cannot move is not worth failing a status call over */
  }
  return stateDir;
}

function contextOf(ctx) {
  const home = homeOf(ctx);
  return {
    home,
    profile: profileOf(ctx, home),
    stateDir: adoptLegacyStateDir(home, stateDirOf(home)),
  };
}

module.exports = { contextOf, expandTilde, homeOf, legacyStateDirOf, profileOf, service, stateDirOf };
