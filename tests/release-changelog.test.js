import test from 'node:test'
import assert from 'node:assert/strict'
import { releaseChangelog } from '../scripts/changelog.mjs'

const SAMPLE = `# Changelog

本文件记录版本变更。

## [Unreleased]

### 新增

- 条目一
- 条目二

## [2.0.0] - 2026-11-30

### 修复

- 旧条目
`

test('moves unreleased entries into a dated section and keeps older versions', () => {
  const result = releaseChangelog(SAMPLE, '2.0.1', '2026-12-01')
  assert.equal(result, `# Changelog

本文件记录版本变更。

## [Unreleased]

## [2.0.1] - 2026-12-01

### 新增

- 条目一
- 条目二

## [2.0.0] - 2026-11-30

### 修复

- 旧条目
`)
})

test('a release with no older version sections ends after the new section', () => {
  const text = '# Changelog\n\n## [Unreleased]\n\n### 修复\n\n- 修复一\n'
  const result = releaseChangelog(text, '0.1.0', '2026-01-02')
  assert.equal(result, '# Changelog\n\n## [Unreleased]\n\n## [0.1.0] - 2026-01-02\n\n### 修复\n\n- 修复一\n')
})

test('keeps multi-line entries and blank lines inside the released section', () => {
  const text = '## [Unreleased]\n\n### 修复\n\n- 第一条：\n  续行内容\n\n- 第二条\n\n'
  const result = releaseChangelog(text, '1.0.0', '2026-02-03')
  assert.match(result, /## \[1\.0\.0\] - 2026-02-03\n\n### 修复\n\n- 第一条：\n  续行内容\n\n- 第二条\n$/)
  assert.equal(result.startsWith('## [Unreleased]\n\n## [1.0.0] - 2026-02-03'), true)
})

test('rejects an empty unreleased section', () => {
  assert.throws(
    () => releaseChangelog('## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n', '1.0.1', '2026-02-02'),
    /no entries/,
  )
})

test('rejects a missing unreleased heading', () => {
  assert.throws(
    () => releaseChangelog('# Changelog\n\n## [1.0.0] - 2026-01-01\n', '1.0.1', '2026-02-02'),
    /missing the "## \[Unreleased\]" heading/,
  )
})

test('rejects a version that already has a section', () => {
  assert.throws(() => releaseChangelog(SAMPLE, '2.0.0', '2026-12-01'), /already has a section for 2\.0\.0/)
})

test('rejects a malformed release date and an empty version', () => {
  assert.throws(() => releaseChangelog(SAMPLE, '2.0.1', '2026/12/01'), /date must be YYYY-MM-DD/)
  assert.throws(() => releaseChangelog(SAMPLE, '', '2026-12-01'), /version is required/)
})