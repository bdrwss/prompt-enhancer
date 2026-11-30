#!/usr/bin/env node
/**
 * Run the test suite with Node's built-in coverage and enforce a line floor.
 *
 * Node prints the coverage table on the same stream as the test reporter, so the
 * script captures both, echoes them, reads the `all files` row, and fails when
 * line coverage drops below COVERAGE_MIN_LINE (default 90). It also writes the
 * summary into the GitHub step summary when running in CI.
 */

import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import process from 'node:process'

const MIN_LINE = Number(process.env.COVERAGE_MIN_LINE ?? 90)
const patterns = process.argv.slice(2)
if (patterns.length === 0) patterns.push('tests/*.test.js')

const run = spawnSync(process.execPath, ['--test', '--experimental-test-coverage', ...patterns], {
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
})
const output = `${run.stdout ?? ''}${run.stderr ?? ''}`
process.stdout.write(output)

if (run.status !== 0) {
  console.error(`✗ tests failed with exit code ${String(run.status)}`)
  process.exit(run.status ?? 1)
}

const match = /all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/.exec(output)
if (match === null) {
  console.error('✗ could not read the coverage summary from the test output')
  process.exit(1)
}
const line = Number(match[1])
const branch = Number(match[2])
const functions = Number(match[3])
const summary = `Coverage line / branch / functions: ${line}% / ${branch}% / ${functions}%`
console.log(`\n${summary}`)

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${summary}\n\nLine floor: ${MIN_LINE}%\n`)
}
if (line < MIN_LINE) {
  console.error(`::error::line coverage ${String(line)}% is below the ${String(MIN_LINE)}% floor`)
  process.exit(1)
}
console.log(`✓ line coverage ${line}% meets the ${MIN_LINE}% floor`)