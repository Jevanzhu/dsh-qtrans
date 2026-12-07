'use strict';

/**
 * The relay password, on this machine only.
 *
 * The page takes it as a plain input and this file keeps it: one line of JSON
 * beside settings.json, outside the DSH home, so it never rides a snapshot to
 * the other machine. Two machines each hold their own.
 */

const fs = require('node:fs');
const path = require('node:path');

const FILENAME = 'credentials.json';

function fileOf(stateDir) {
  return path.join(stateDir, FILENAME);
}

/** The stored password, or an empty string when there is none. */
function read(stateDir) {
  try {
    const value = JSON.parse(fs.readFileSync(fileOf(stateDir), 'utf8'));
    const password = value && value.webdavPassword;
    return typeof password === 'string' ? password : '';
  } catch {
    return '';
  }
}

/**
 * Replace the stored password.
 * @param stateDir ~/.dsh/qtrans.
 * @param password What the user typed; never logged, never returned by a route.
 * @returns The file it landed in.
 */
function write(stateDir, password) {
  fs.mkdirSync(stateDir, { recursive: true });
  const file = fileOf(stateDir);
  fs.writeFileSync(file, JSON.stringify({ webdavPassword: String(password) }, null, 2) + '\n', { mode: 0o600 });
  // Windows has no POSIX bits to give; elsewhere a pre-existing file keeps its mode.
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* a filesystem that cannot narrow the mode is still a per-user directory */
  }
  return file;
}

module.exports = { FILENAME, fileOf, read, write };
