import { useMemo, useState } from 'react'
import { initialDiffExpansion, splitGitDiffSections } from '../../utils/diffExpansion'
import { GitDiff } from '../GitDiff'

export function DiffPreview({ diff, file }: { diff: string; file?: string }): React.JSX.Element {
  const sections = useMemo(() => splitGitDiffSections(diff), [diff])
  const [source, setSource] = useState({ diff, file })
  const [expanded, setExpanded] = useState<Set<number>>(() => initialDiffExpansion(sections, file))
  if (source.diff !== diff || source.file !== file) {
    setSource({ diff, file })
    setExpanded(initialDiffExpansion(sections, file))
  }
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
            onOpenChange={(open) =>
              setExpanded((current) => {
                const next = new Set(current)
                if (open) next.add(index)
                else next.delete(index)
                return next
              })
            }
          />
        </div>
      ))}
    </>
  )
}
