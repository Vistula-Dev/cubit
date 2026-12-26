import { useMemo, useState } from 'react'
import { parseGitDiff } from '../../utils/parseGitDiff'
import { GitDiff } from '../GitDiff'

export function DiffPreview({ diff, file }: { diff: string; file?: string }): React.JSX.Element {
  const sections = useMemo(
    () =>
      diff
        .split(/(?=^diff --git )/m)
        .filter(Boolean)
        .map((section) => ({
          section,
          name: section.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1] ?? 'File'
        })),
    [diff]
  )
  const [expanded, setExpanded] = useState<Set<number>>(() => {
    if (file) return new Set(sections.flatMap(({ name }, index) => (name === file ? [index] : [])))
    const result = new Set<number>()
    let rows = 0
    for (const [index, { section }] of sections.entries()) {
      const changed = section
        .split(/\r?\n/)
        .filter(
          (line) =>
            (line.startsWith('+') && !line.startsWith('+++ ')) ||
            (line.startsWith('-') && !line.startsWith('--- '))
        ).length
      if (changed > 1000) continue
      const count = parseGitDiff(section, true).length
      if (result.size >= 5 || rows + count > 500) break
      result.add(index)
      rows += count
    }
    return result
  })
  return (
    <>
      {sections.map(({ section, name }, index) => (
        <div
          key={index}
          className="mb-4 min-w-0"
          ref={file === name ? (node) => node?.scrollIntoView({ block: 'start' }) : undefined}
        >
          <GitDiff
            diff={section}
            empty="No diff."
            fileName={name}
            open={expanded.has(index)}
            onOpenChange={(open) => setExpanded(open ? new Set([index]) : new Set())}
          />
        </div>
      ))}
    </>
  )
}
