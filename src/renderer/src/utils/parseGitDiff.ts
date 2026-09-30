export type GitDiffLineKind = 'skip' | 'addition' | 'deletion' | 'context' | 'metadata'

export interface GitDiffLine {
  content: string
  kind: GitDiffLineKind
  newLine: number | null
  oldLine: number | null
  hiddenLines?: GitDiffLine[]
}

export function parseGitDiff(diff: string, collapseContext = false): GitDiffLine[] {
  const lines = diff.replace(/\r\n/g, '\n').split('\n')
  if (lines.at(-1) === '') lines.pop()
  let oldLine: number | null = null
  let newLine: number | null = null
  let nextOldLine = 1
  const result: GitDiffLine[] = []

  for (const content of lines) {
    const hunk = content.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (hunk) {
      const start = Number(hunk[1])
      const skipped = start - nextOldLine
      if (skipped > 0)
        result.push({
          content: `${skipped} ${skipped === 1 ? 'line' : 'lines'} unchanged`,
          kind: 'skip',
          oldLine: null,
          newLine: null
        })
      oldLine = start
      newLine = Number(hunk[2])
      nextOldLine = start
      continue
    }
    if (content.startsWith('diff --git ')) {
      oldLine = null
      newLine = null
      nextOldLine = 1
      continue
    }
    if (/^(index |--- |\+\+\+ )/.test(content)) continue
    if (content.startsWith('+') && !content.startsWith('+++ ')) {
      const line = { content, kind: 'addition' as const, oldLine: null, newLine }
      if (newLine !== null) newLine++
      result.push(line)
      continue
    }
    if (content.startsWith('-') && !content.startsWith('--- ')) {
      const line = { content, kind: 'deletion' as const, oldLine, newLine: null }
      if (oldLine !== null) nextOldLine = ++oldLine
      result.push(line)
      continue
    }
    if (content.startsWith(' ') && oldLine !== null && newLine !== null) {
      const line = { content, kind: 'context' as const, oldLine, newLine }
      nextOldLine = ++oldLine
      newLine++
      result.push(line)
      continue
    }
    result.push({ content, kind: 'metadata', oldLine: null, newLine: null })
  }
  if (!collapseContext) return result

  const collapsed: GitDiffLine[] = []
  for (let index = 0; index < result.length;) {
    if (result[index].kind !== 'context') {
      collapsed.push(result[index++])
      continue
    }
    let end = index + 1
    while (result[end]?.kind === 'context') end++
    if (end - index > 12) {
      const hiddenLines = result.slice(index + 3, end - 3)
      collapsed.push(
        ...result.slice(index, index + 3),
        {
          content: `${hiddenLines.length} lines unchanged`,
          kind: 'skip',
          oldLine: null,
          newLine: null,
          hiddenLines
        },
        ...result.slice(end - 3, end)
      )
    } else collapsed.push(...result.slice(index, end))
    index = end
  }
  return collapsed
}
