#!/usr/bin/env node
/**
 * Syntax-check every JavaScript file in the repository.
 *
 * The old `pnpm check` listed each file by hand, so a new module could silently
 * go unchecked (and did, twice). Walking the tree keeps the gate complete and
 * is fast enough: `node --check` spawns per file in well under a second here.
 */

import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.cwd()
const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'dist', 'artifacts'])
const SOURCE_PATTERN = /\.(?:js|mjs|cjs)$/

/**
 * Collect every source file below a directory, skipping build output and VCS
 * state. Sorted for a stable report order.
 */
function collect(directory) {
  const found = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue
      found.push(...collect(path.join(directory, entry.name)))
      continue
    }
    if (entry.isFile() && SOURCE_PATTERN.test(entry.name)) found.push(path.join(directory, entry.name))
  }
  return found
}

const files = collect(root).sort()
const failures = []
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
  } catch (error) {
    failures.push({ file: path.relative(root, file), detail: String(error.stderr ?? error.message).trim() })
  }
}

if (failures.length > 0) {
  for (const { file, detail } of failures) {
    console.error(`✗ ${file}\n${detail.split('\n').map(line => `    ${line}`).join('\n')}`)
  }
  console.error(`\n${String(failures.length)} of ${String(files.length)} files failed node --check`)
  process.exit(1)
}

console.log(`✓ ${String(files.length)} files pass node --check`)