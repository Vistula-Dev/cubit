export interface GitDiffSection {
  name: string
  section: string
}

export interface GitDiffSummary {
  added: number
  removed: number
  lines: number
}

const maxInitialOpenFiles = 5
const maxInitialOpenRows = 500
const maxAutoOpenChanges = 1000

export function splitGitDiffSections(diff: string): GitDiffSection[] {
  return diff
    .split(/(?=^diff --git )/m)
    .filter(Boolean)
    .map((section) => ({
      section,
      name: section.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1] ?? 'File'
    }))
}

export function changedFileSections(diff: string): GitDiffSection[] {
  return splitGitDiffSections(diff).filter(({ section }) => section.startsWith('diff --git '))
}

export function summarizeGitDiff(section: string): GitDiffSummary {
  const raw = section.split(/\r?\n/)
  if (raw.at(-1) === '') raw.pop()
  let added = 0
  let removed = 0
  let lines = 0
  for (const line of raw) {
    if (
      line.startsWith('diff --git ') ||
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ') ||
      line.startsWith('@@ ')
    )
      continue
    if (line.startsWith('+')) added++
    else if (line.startsWith('-')) removed++
    lines++
  }
  return { added, removed, lines }
}

export function initialDiffExpansion(sections: GitDiffSection[], file?: string): Set<number> {
  if (file) return new Set(sections.flatMap(({ name }, index) => (name === file ? [index] : [])))
  const result = new Set<number>()
  let rows = 0
  for (const [index, { section }] of sections.entries()) {
    const { added, removed, lines } = summarizeGitDiff(section)
    if (added + removed > maxAutoOpenChanges) continue
    if (result.size >= maxInitialOpenFiles) break
    if (rows + lines > maxInitialOpenRows) {
      if (result.size === 0) continue
      break
    }
    result.add(index)
    rows += lines
  }
  return result
}
