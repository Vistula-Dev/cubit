import { Text } from '@mantine/core'
import { Fragment, useState } from 'react'
import { parseGitDiff, type GitDiffLine } from '../utils/parseGitDiff'

const lineStyles: Record<GitDiffLine['kind'], string> = {
  skip: 'bg-background-secondary/40 py-0.5 text-center text-foreground-secondary',
  addition: 'bg-kanban-done/20',
  deletion: 'bg-danger/20',
  context: '',
  metadata: 'text-foreground-secondary'
}

function DiffRow({ line }: { line: GitDiffLine }): React.JSX.Element {
  return (
    <div
      className={`grid min-w-full w-max grid-cols-[minmax(2rem,max-content)_minmax(max-content,1fr)] ${lineStyles[line.kind]}`}
    >
      <span
        aria-hidden
        className="select-none border-r border-foreground-secondary/30 px-1 text-right text-foreground-secondary"
      >
        {line.newLine ?? line.oldLine}
      </span>
      <code className="px-2">{line.content || ' '}</code>
    </div>
  )
}

function DiffLines({ lines }: { lines: GitDiffLine[] }): React.JSX.Element {
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set())
  return (
    <div className="py-1">
      {lines.map((line, index) =>
        line.kind === 'skip' ? (
          <Fragment key={index}>
            <div className={lineStyles.skip}>
              {line.hiddenLines ? (
                <button
                  aria-expanded={expanded.has(index)}
                  className="w-full cursor-pointer hover:text-foreground"
                  onClick={() =>
                    setExpanded((current) => {
                      const next = new Set(current)
                      if (next.has(index)) next.delete(index)
                      else next.add(index)
                      return next
                    })
                  }
                  type="button"
                >
                  {expanded.has(index) ? `Hide ${line.content}` : line.content}
                </button>
              ) : (
                line.content
              )}
            </div>
            {expanded.has(index) &&
              line.hiddenLines?.map((hidden, hiddenIndex) => (
                <DiffRow key={hiddenIndex} line={hidden} />
              ))}
          </Fragment>
        ) : (
          <DiffRow key={index} line={line} />
        )
      )}
    </div>
  )
}

export default function GitDiff({
  diff,
  empty,
  fileName,
  initiallyOpen = true
}: {
  diff: string
  empty: string
  fileName: string
  initiallyOpen?: boolean
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(initiallyOpen)
  const lines = expanded ? parseGitDiff(diff, true) : []
  return (
    <details
      aria-label={`Git diff for ${fileName}`}
      className="min-w-0 overflow-hidden rounded-md bg-background text-xs"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="cursor-pointer bg-foreground-secondary/20 px-3 py-1">
        <Text span className="break-all" fw={600} size="sm">
          {fileName}
        </Text>
      </summary>
      {lines.length ? (
        <div className="overflow-x-auto">
          <DiffLines lines={lines} />
        </div>
      ) : (
        <Text p="xs" size="sm">
          {empty}
        </Text>
      )}
    </details>
  )
}
