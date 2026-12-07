/**
 * Enforce the word ceilings in `scripts/harness/doc-budgets.manifest.json`.
 * Missing files, invalid ceilings, and declared paths that leave the repository fail;
 * `--list` reports current usage.
 * Only listed standing docs are budgeted. Ceilings ratchet down with at least
 * 5% headroom; raising one requires the justification defined in `docs/AGENTS.md`.
 *
 * A word is a whitespace-delimited token or one CJK ideograph — the counting rule
 * lives in `doc-words.ts`, shared with the bootstrap seed so ceilings and their
 * enforcement cannot be measured in different units.
 *
 *   node scripts/harness/verify-doc-budgets.ts [--root <path>] [--list]
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { countDocWords } from './doc-words.ts'
import { isEntryPoint, resolveRepoRoot } from './harness-root.ts'
import { insideRoot } from './manifest.ts'

const MANIFEST_REL = 'scripts/harness/doc-budgets.manifest.json'

/**
 * Read the manifest as declared ceilings. A non-object is the same defect as a
 * missing file: the gate cannot know what to enforce, so it must not pass.
 */
function readManifest(root: string): Record<string, unknown> {
  const path = resolve(root, MANIFEST_REL)
  if (!existsSync(path)) {
    throw new Error(`no budget manifest at ${MANIFEST_REL}; create it with the harness bootstrap script or write \`{}\` to disable budgeting.`)
  }
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${MANIFEST_REL} must be a JSON object mapping a document path to a word ceiling`)
  }
  return parsed as Record<string, unknown>
}

function main(): void {
  let root: string
  try {
    root = resolveRepoRoot()
  } catch (error: unknown) {
    console.error(`verify-doc-budgets: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }

  let manifest: Record<string, unknown>
  try {
    manifest = readManifest(root)
  } catch (error: unknown) {
    console.error(`verify-doc-budgets: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }

  const listOnly = process.argv.includes('--list')
  const failures: string[] = []
  const rows: string[] = []

  for (const [path, declared] of Object.entries(manifest)) {
    const ceiling = typeof declared === 'number' ? declared : Number.NaN
    if (!Number.isInteger(ceiling) || ceiling <= 0) {
      rows.push(`BAD   ${'—'.padStart(6)} / ${String(declared).padEnd(6)} ${path}`)
      failures.push(`${path}: ceiling must be a positive integer, got ${String(declared)}`)
      continue
    }
    const abs = resolve(root, path)
    // A declared key is a repository-relative path. `C:/doc.md` resolves outside and
    // reads a file the budget was never meant to bound, so the entry fails here rather
    // than measuring something else.
    if (!insideRoot(root, abs)) {
      rows.push(`OUT   ${'—'.padStart(6)} / ${String(ceiling).padEnd(6)} ${path}`)
      failures.push(`${path}: resolves outside the repository — a budget entry is a repository-relative path`)
      continue
    }
    if (!existsSync(abs)) {
      rows.push(`MISS  ${'—'.padStart(6)} / ${String(ceiling).padEnd(6)} ${path}`)
      failures.push(`${path}: budgeted file does not exist (renamed or deleted? update ${MANIFEST_REL} in the same change)`)
      continue
    }
    const words = countDocWords(readFileSync(abs, 'utf8'))
    rows.push(`${words <= ceiling ? 'ok  ' : 'OVER'}  ${String(words).padStart(6)} / ${String(ceiling).padEnd(6)} ${path}`)
    if (words > ceiling) {
      failures.push(`${path}: ${words} words exceeds the ${ceiling}-word ceiling — relocate or condense per docs/AGENTS.md (raising the ceiling requires justification in the same change)`)
    }
  }

  if (listOnly) {
    console.log(rows.join('\n'))
    process.exit(0)
  }

  if (failures.length > 0) {
    console.error('verify-doc-budgets failed:\n')
    for (const failure of failures) console.error(`  ${failure}`)
    console.error('\nSee docs/AGENTS.md for the documentation standard and the relocation-first rule.')
    process.exit(1)
  }

  console.log(`verify-doc-budgets: ${Object.keys(manifest).length} budgeted docs within ceiling.`)
}

if (isEntryPoint(import.meta.url)) main()
