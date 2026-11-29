#!/usr/bin/env node
// One-command local release: build, test, bump the version, commit, tag, push.
// The pushed tag triggers .github/workflows/release.yml, which validates the
// tag against package.json and publishes the GitHub Release with an npm tarball.

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { releaseChangelog } from './changelog.mjs'

const root = process.cwd()
const argv = process.argv.slice(2)
const flags = new Set(argv.filter(arg => arg.startsWith('--')))
const target = argv.find(arg => !arg.startsWith('--'))
const dryRun = flags.has('--dry-run')
const skipTests = flags.has('--skip-tests')
const noPush = flags.has('--no-push')

if (flags.has('--help')) {
  console.error('用法: pnpm release <patch|minor|major|x.y.z> [--dry-run] [--skip-tests] [--no-push]')
  process.exit(0)
}
if (!target) {
  console.error('用法: pnpm release <patch|minor|major|x.y.z> [--dry-run] [--skip-tests] [--no-push]')
  process.exit(1)
}

const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: 'inherit' })
const capture = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim()

const pkgPath = path.join(root, 'package.json')
const changelogPath = path.join(root, 'CHANGELOG.md')
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
const current = pkg.version
const now = new Date()
const releaseDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

const semver = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

function parseVersion(value) {
  const match = semver.exec(value)
  if (!match) throw new Error(`无效的版本号: ${value}`)
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4] ?? '' }
}

function formatVersion(version) {
  return `${version.major}.${version.minor}.${version.patch}${version.pre ? `-${version.pre}` : ''}`
}

function bump(from, requested) {
  const base = parseVersion(from)
  if (requested === 'major') return `${base.major + 1}.0.0`
  if (requested === 'minor') return `${base.major}.${base.minor + 1}.0`
  if (requested === 'patch') return `${base.major}.${base.minor}.${base.patch + 1}`
  const next = parseVersion(requested)
  if (next.major === base.major && next.minor === base.minor && next.patch === base.patch && !next.pre && !base.pre) {
    throw new Error(`目标版本与当前版本相同: ${from}`)
  }
  return formatVersion(next)
}

const next = bump(current, target)
const tag = `v${next}`

const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
if (branch !== 'main') {
  console.error(`发版必须在 main 分支执行，当前为 ${branch}`)
  process.exit(1)
}

const dirty = capture('git', ['status', '--porcelain'])
if (dirty) {
  console.error('工作区有未提交改动，请先提交或还原：\n' + dirty)
  process.exit(1)
}

if (capture('git', ['ls-remote', '--tags', 'origin', tag])) {
  console.error(`远程已存在 tag ${tag}，请改用其他版本号`)
  process.exit(1)
}

let changelogAfter
try {
  changelogAfter = releaseChangelog(readFileSync(changelogPath, 'utf8'), next, releaseDate)
} catch (error) {
  console.error(`CHANGELOG.md 无法收口：${error.message}`)
  process.exit(1)
}

console.log(`\n发版计划: ${current} -> ${next}  (tag ${tag})`)
console.log(`  1. 更新 package.json 版本并收口 CHANGELOG.md（[Unreleased] -> [${next}] - ${releaseDate}）`)
console.log('  2. pnpm build       重新生成 client.js')
console.log(skipTests ? '  3. 跳过测试 (--skip-tests)' : '  3. node --test tests/*.test.js')
console.log('  4. 提交 chore(release): ' + tag)
console.log('  5. 创建附注 tag ' + tag)
console.log(noPush ? '  6. 不推送 (--no-push)' : '  6. 推送 main 与 tag（触发 Release workflow）')

if (dryRun) {
  console.log('\n--dry-run：未改动任何文件。\n')
  process.exit(0)
}

try {
  // Bump first, then build and test: the suite then validates the exact state
  // being committed. A stale version pin in artifact.test.js previously slipped
  // through because tests ran before the bump.
  pkg.version = next
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
  writeFileSync(changelogPath, changelogAfter, 'utf8')

  run(process.execPath, ['scripts/build.mjs'])
  if (!skipTests) run(process.execPath, ['--test', 'tests/*.test.js'])

  run('git', ['add', 'package.json', 'client.js', 'CHANGELOG.md'])
  run('git', ['commit', '-m', `chore(release): ${tag}`])
  run('git', ['tag', '-a', tag, '-m', tag])

  if (!noPush) {
    run('git', ['push', 'origin', 'main'])
    run('git', ['push', 'origin', tag])
  }

  console.log(`\n✓ 发版完成: ${tag}`)
  if (noPush) console.log(`  本地已提交并打 tag，推送命令: git push origin main ${tag}\n`)
  else console.log('  tag 已推送，Release workflow 正在创建 GitHub Release。\n')
} catch (error) {
  console.error(`\n✗ 发版中断: ${error.message}`)
  console.error('  可用 `git status` 检查工作区；提交与 tag 未完成时可用 `git checkout -- package.json CHANGELOG.md` 还原版本号与 CHANGELOG。')
  process.exit(1)
}