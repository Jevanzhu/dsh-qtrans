/**
 * Verify that relative links in Markdown resolve to a real file and that fragment
 * targets exist in their destination document.
 *
 * Scope is Markdown plus a small set of ignored directories; external URLs are not
 * fetched. This is a deliberately shallow scan — it proves a target exists, not that
 * the prose around it is accurate.
 *
 *   node scripts/harness/verify-md-links.ts [--root <path>] [--list]
 *   node scripts/harness/verify-md-links.ts --write-baseline [--accept-new]
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { documentAnchors, isExternalTarget, linkTargets, markdownFiles, proseLines } from './markdown.ts'
import { isEntryPoint, resolveRepoRoot } from './harness-root.ts'
import { runBaselineGate, reportBaseline } from './baseline.ts'

/** A resolved link that points at nothing. */
interface Violation {
  path: string
  line: number
  target: string
  reason: string
}

/** Split a link target into its path and fragment parts. */
function splitTarget(target: string): { path: string; fragment: string } {
  const hash = target.indexOf('#')
  if (hash === -1) return { path: target, fragment: '' }
  return { path: target.slice(0, hash), fragment: target.slice(hash + 1) }
}

/** Find every link whose target file or anchor is missing. */
export function findLinkViolations(root: string, files: readonly string[]): Violation[] {
  const violations: Violation[] = []
  const anchorCache = new Map<string, Set<string>>()
  const anchorsOf = (relPath: string): Set<string> => {
    const cached = anchorCache.get(relPath)
    if (cached !== undefined) return cached
    const anchors = documentAnchors(readFileSync(resolve(root, relPath), 'utf8'))
    anchorCache.set(relPath, anchors)
    return anchors
  }

  for (const relPath of files) {
    const source = readFileSync(resolve(root, relPath), 'utf8')
    for (const { line, target } of linkTargets(proseLines(source))) {
      if (isExternalTarget(target)) continue
      const { path, fragment } = splitTarget(target)
      if (path === '') continue
      // Strip an optional query string before touching the filesystem.
      const cleanPath = path.split('?')[0] ?? path
      const decoded = safeDecode(cleanPath)
      const absTarget = resolve(dirname(resolve(root, relPath)), decoded)
      if (!existsSync(absTarget)) {
        violations.push({ path: relPath, line, target, reason: `target does not exist: ${decoded}` })
        continue
      }
      if (fragment === '') continue
      let stats
      try {
        stats = statSync(absTarget)
      } catch {
        continue
      }
      if (!stats.isFile() || !decoded.toLowerCase().endsWith('.md')) continue
      const relTarget = relative(root, absTarget).split(sep).join('/')
      if (!relTarget.startsWith('..') && !anchorsOf(relTarget).has(fragment)) {
        violations.push({ path: relPath, line, target, reason: `missing anchor #${fragment} in ${relTarget}` })
      }
    }
  }
  return violations
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function main(): void {
  let root: string
  try {
    root = resolveRepoRoot()
  } catch (error: unknown) {
    console.error(`verify-md-links: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }

  const files = markdownFiles(root)
  if (process.argv.includes('--list')) {
    console.log(files.join('\n'))
    process.exit(0)
  }
  // An empty scan surface passes every link check there is; the failure mode it
  // hides — a patterns file that matches nothing, or a root resolved too high — is
  // exactly the one worth failing on. Recording an empty surface is allowed: the
  // ledger has nothing to adopt, which is a fact rather than a silent pass.
  if (files.length === 0 && !process.argv.includes('--write-baseline')) {
    console.error('verify-md-links: no Markdown file to scan; a gate that scanned nothing must not pass (check `scripts/harness/markdown-patterns.json` and the repository root).')
    process.exit(1)
  }

  const violations = findLinkViolations(root, files)
  // A link target is stable under unrelated edits; a line number is not, so the
  // ledger keys on the target and survives reformatting above it.
  const run = runBaselineGate(
    root,
    'markdown-links',
    violations,
    (violation: Violation): string => `${violation.path}|${violation.target}`,
  )
  if (run.action === 'recorded') process.exit(0)

  const { outcome } = run
  const remaining = outcome.remaining
  if (remaining.length === 0) {
    console.log(`verify-md-links: ${files.length} Markdown file(s) scanned, every relative link resolves.`)
    reportBaseline(outcome, 'markdown-links')
    process.exit(0)
  }

  console.error('verify-md-links: broken links found:')
  for (const violation of remaining) {
    console.error(`  ${violation.path}:${violation.line} — ${violation.reason} (link target ${JSON.stringify(violation.target)})`)
  }
  reportBaseline(outcome, 'markdown-links')
  process.exit(1)
}

if (isEntryPoint(import.meta.url)) main()