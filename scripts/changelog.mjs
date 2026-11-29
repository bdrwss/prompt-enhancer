/**
 * Keep a Changelog bookkeeping used by scripts/release.mjs.
 *
 * The release script owns the version bump; this module owns the matching
 * CHANGELOG edit so a release cannot ship without a dated section: the current
 * `[Unreleased]` entries move under `## [x.y.z] - date`, and a fresh, empty
 * `[Unreleased]` heading is left behind for the next cycle.
 */

const UNRELEASED_HEADING = '## [Unreleased]'
const SECTION_HEADING = /^## \[[^\]]+\]/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Move the Unreleased entries into a dated version section.
 * @param text - current CHANGELOG.md contents.
 * @param version - version being released, without the leading `v`.
 * @param date - release date as `YYYY-MM-DD`.
 * @returns the rewritten CHANGELOG.md contents, ending in one newline.
 * @throws when the heading is missing, the section is empty, or the version already exists.
 */
export function releaseChangelog(text, version, date) {
  if (typeof version !== 'string' || version.trim() === '') {
    throw new Error('releaseChangelog: version is required')
  }
  if (!DATE_PATTERN.test(date)) {
    throw new Error(`releaseChangelog: date must be YYYY-MM-DD, got ${String(date)}`)
  }
  const lines = text.split('\n')
  const unreleasedAt = lines.findIndex(line => line.trim() === UNRELEASED_HEADING)
  if (unreleasedAt === -1) {
    throw new Error(`CHANGELOG.md is missing the "${UNRELEASED_HEADING}" heading`)
  }
  if (new RegExp(`^## \\[${escapeRegExp(version)}\\]`, 'm').test(text)) {
    throw new Error(`CHANGELOG.md already has a section for ${version}`)
  }

  const nextSectionAt = lines.findIndex((line, index) => index > unreleasedAt && SECTION_HEADING.test(line))
  const sectionEnd = nextSectionAt === -1 ? lines.length : nextSectionAt
  const sectionLines = lines.slice(unreleasedAt + 1, sectionEnd)

  const firstEntry = sectionLines.findIndex(line => line.trim() !== '')
  let lastEntry = -1
  for (let index = sectionLines.length - 1; index >= 0; index -= 1) {
    if (sectionLines[index].trim() !== '') { lastEntry = index; break }
  }
  if (firstEntry === -1) {
    throw new Error('the "[Unreleased]" section has no entries to release')
  }

  const beforeLines = lines.slice(0, unreleasedAt)
  while (beforeLines.length > 0 && beforeLines[beforeLines.length - 1].trim() === '') beforeLines.pop()
  const before = beforeLines.join('\n')
  const body = sectionLines.slice(firstEntry, lastEntry + 1).join('\n')
  const after = lines.slice(sectionEnd).join('\n').replace(/^\n+/, '')

  const parts = []
  if (before !== '') parts.push(before, '')
  parts.push(UNRELEASED_HEADING, '', `## [${version}] - ${date}`, '', body)
  if (after !== '') parts.push('', after)
  return `${parts.join('\n').replace(/\n+$/, '')}\n`
}