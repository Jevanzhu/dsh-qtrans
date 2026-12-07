/**
 * The reader every declaration file shares. A gate owns the fields it declares; the
 * shape of declaring them does not belong to any one gate — the BOM a Windows editor
 * writes, the JSON parse, the "must be an object" floor, the `{}` short-circuit, the
 * unknown-field guard, and the repo-relative path rule.
 *
 * The path rule is here because it used to be everywhere: five copies of "a declared
 * path stays inside the repository" answered five different ways, and every one of them
 * accepted `C:/x`, which `resolve()` turns into a path outside the repository. A rule
 * that guards five gates is written once and called five times, so a hole is one edit.
 *
 * Copied into the target repository beside the gates, so imports stay on `node:path`.
 */

import { isAbsolute, relative } from 'node:path'

/** A declaration file after the shape checks, before a gate reads its own fields. */
export interface ManifestObject {
  record?: Record<string, unknown>
  /** True for `{}`: nothing is declared, so the gate has nothing to check. */
  empty?: boolean
  error?: string
}

/** A declared path normalized to forward slashes, or the reason it is unusable. */
export interface PathRead {
  path?: string
  error?: string
}

/**
 * A drive letter survives `/` normalization, so it survives to `resolve()`, where
 * `resolve('G:/repo', 'C:/x')` is `C:\x` — outside the repository. A UNC prefix
 * normalizes to a leading `//` and is caught by the leading-slash rule.
 */
const DRIVE = /^[A-Za-z]:/

/**
 * Strip the byte-order mark JSON.parse refuses, then apply the shape every declaration
 * file shares. `allowed` is the gate's own field table: a typo in a hand-written
 * manifest is an error, never a field the gate silently ignores.
 */
export function parseManifestObject(text: string, allowed: readonly string[]): ManifestObject {
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error: unknown) {
    return { error: `not valid JSON: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { error: 'must be a JSON object' }
  }
  const record = value as Record<string, unknown>
  if (Object.keys(record).length === 0) return { empty: true }
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) return { error: `unknown field ${JSON.stringify(key)}` }
  }
  return { record }
}

/**
 * Read one declared path. The declaration is repository-relative by construction, so
 * every absolute form is rejected here — leading slash, drive letter, and `..` — rather
 * than left for the caller's `resolve()` to quietly honor.
 */
export function relativePath(value: unknown, what: string): PathRead {
  if (typeof value !== 'string' || value.trim() === '') return { error: `${what} must be a non-empty string` }
  const normalized = value.replace(/\\/g, '/').replace(/\/+$/, '')
  if (normalized.startsWith('/') || DRIVE.test(normalized) || normalized.split('/').includes('..')) {
    return { error: `${what} ${JSON.stringify(value)}: must be a relative path without \`..\` or a drive letter` }
  }
  return { path: normalized }
}

/**
 * Whether an absolute path stays under `root`. `relative()` alone is not enough on
 * Windows: a declared `C:/x` resolves outside, yet relatives to `C:\x`, which does not
 * start with `..`. The answer to "did this path leave the repository" has to reject an
 * absolute remainder as well.
 */
export function insideRoot(root: string, abs: string): boolean {
  const rel = relative(root, abs)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}
