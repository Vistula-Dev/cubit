export type GitDiffLineKind = 'file' | 'hunk' | 'addition' | 'deletion' | 'context' | 'metadata'

export interface GitDiffLine {
  content: string
  kind: GitDiffLineKind
  newLine: number | null
  oldLine: number | null
}

export function parseGitDiff(diff: string): GitDiffLine[] {
  const lines = diff.replace(/\r\n/g, '\n').split('\n')
  if (lines.at(-1) === '') lines.pop()
  let oldLine: number | null = null
  let newLine: number | null = null

  return lines.map((content) => {
    const hunk = content.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
      return { content, kind: 'hunk', oldLine: null, newLine: null }
    }
    if (content.startsWith('diff --git ')) {
      oldLine = null
      newLine = null
      return { content, kind: 'file', oldLine: null, newLine: null }
    }
    if (content.startsWith('+') && !content.startsWith('+++ ')) {
      const line = { content, kind: 'addition' as const, oldLine: null, newLine }
      if (newLine !== null) newLine++
      return line
    }
    if (content.startsWith('-') && !content.startsWith('--- ')) {
      const line = { content, kind: 'deletion' as const, oldLine, newLine: null }
      if (oldLine !== null) oldLine++
      return line
    }
    if (content.startsWith(' ') && oldLine !== null && newLine !== null) {
      const line = { content, kind: 'context' as const, oldLine, newLine }
      oldLine++
      newLine++
      return line
    }
    return { content, kind: 'metadata', oldLine: null, newLine: null }
  })
}
