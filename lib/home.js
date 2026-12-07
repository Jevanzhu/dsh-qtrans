'use strict';

/**
 * Where this installation lives: the DSH home, the booted profile, and the
 * sibling directory this plugin owns for settings and the last synced state.
 */

const os = require('node:os');
const path = require('node:path');

const DEFAULT_PROFILE = 'web';

function expandTilde(value) {
  return String(value).replace(/^~(?=$|[\\/])/, os.homedir());
}

/** A Host service, by property or through ctx.get; undefined when absent. */
function service(ctx, name) {
  if (!ctx) return undefined;
  const direct = ctx[name];
  if (direct !== undefined) return direct;
  if (typeof ctx.get !== 'function') return undefined;
  try {
    return ctx.get(name);
  } catch {
    return undefined;
  }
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

/** ~/.dsh-qtrans: next to the DSH home, never inside the synced tree. */
function stateDirOf(home) {
  return path.join(path.dirname(home), '.dsh-qtrans');
}

function contextOf(ctx) {
  const home = homeOf(ctx);
  const profileContext = service(ctx, 'profileContext');
  return {
    home,
    profile: profileOf(ctx, home),
    stateDir: stateDirOf(home),
    packageManager: profileContext && profileContext.packageManager,
  };
}

module.exports = { contextOf, expandTilde, homeOf, profileOf, service, stateDirOf };
