import { useMemo, useState } from 'react'
import { initialDiffExpansion } from '../../utils/diffExpansion'
import { GitDiff } from '../GitDiff'

export function DiffPreview({ diff, file }: { diff: string; file?: string }): React.JSX.Element {
  return <DiffPreviewContent key={JSON.stringify([diff, file])} diff={diff} file={file} />
}

function DiffPreviewContent({ diff, file }: { diff: string; file?: string }): React.JSX.Element {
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
  const [expanded, setExpanded] = useState<Set<number>>(() => initialDiffExpansion(sections, file))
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
