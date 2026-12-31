import { Text } from '@mantine/core'
import { Fragment, useState, type ReactNode } from 'react'
import { parseGitDiff, type GitDiffLine } from '../utils/parseGitDiff'

const lineStyles: Record<GitDiffLine['kind'], string> = {
  skip: 'bg-background-secondary/40 py-0.5 text-center text-foreground-secondary',
  addition: 'border-l-2 border-kanban-done bg-kanban-done/20',
  deletion: 'border-l-2 border-danger bg-danger/20',
  context: 'border-l-2 border-transparent',
  metadata: 'border-l-2 border-transparent text-foreground-secondary'
}
const changedStyles: Partial<Record<GitDiffLine['kind'], string>> = {
  addition: 'bg-kanban-done/50',
  deletion: 'bg-danger/50'
}
const lineSigns: Partial<Record<GitDiffLine['kind'], string>> = { addition: '+', deletion: '-' }

function DiffCode({ line }: { line: GitDiffLine }): React.JSX.Element {
  if (!line.changed)
    return <code className="flex-1 whitespace-pre pr-2">{line.content || ' '}</code>
  const { start, end } = line.changed
  return (
    <code className="flex-1 whitespace-pre pr-2">
      {line.content.slice(0, start)}
      <mark className={`rounded-sm text-foreground ${changedStyles[line.kind]}`}>
        {line.content.slice(start, end)}
      </mark>
      {line.content.slice(end)}
    </code>
  )
}

function DiffRow({ line }: { line: GitDiffLine }): React.JSX.Element {
  return (
    <div
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 1.25rem' }}
      className={`flex min-w-full ${lineStyles[line.kind]}`}
    >
      <span
        aria-hidden
        className="w-16 shrink-0 select-none px-1 text-right text-foreground-secondary"
      >
        {line.newLine ?? line.oldLine}
      </span>
      <span aria-hidden className="w-5 shrink-0 select-none text-center text-foreground-secondary">
        {lineSigns[line.kind]}
      </span>
      <DiffCode line={line} />
    </div>
  )
}

function DiffLines({ lines }: { lines: GitDiffLine[] }): React.JSX.Element {
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set())
  return (
    <div className="min-w-full w-max py-1">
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

/** The lines of a diff, or a text if there are none. */
export function DiffText({ diff, empty }: { diff: string; empty: string }): React.JSX.Element {
  const lines = parseGitDiff(diff, true)
  if (!lines.length)
    return (
      <Text p="xs" size="sm">
        {empty}
      </Text>
    )
  return (
    <div className="overflow-x-auto">
      <DiffLines lines={lines} />
    </div>
  )
}

/** A collapsible file. Its content exists only while it is open. */
export function DiffFile({
  fileName,
  title = fileName,
  details,
  open,
  onOpenChange,
  children
}: {
  fileName: string
  title?: string
  details?: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <details
      aria-label={`Git diff for ${fileName}`}
      className={`${open ? 'diff-file ' : ''}min-w-0 overflow-hidden rounded-md bg-background text-xs`}
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open
        if (next !== open) onOpenChange(next)
      }}
    >
      <summary className="cursor-pointer bg-foreground-secondary/20 px-3 py-1">
        <Text span className="break-all" fw={600} size="sm">
          {title}
        </Text>
        {details}
      </summary>
      {open && children}
    </details>
  )
}

export function GitDiff({
  diff,
  empty,
  fileName,
  open,
  onOpenChange
}: {
  diff: string
  empty: string
  fileName: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}): React.JSX.Element {
  const [internalOpen, setInternalOpen] = useState(true)
  return (
    <DiffFile
      fileName={fileName}
      open={open ?? internalOpen}
      onOpenChange={onOpenChange ?? setInternalOpen}
    >
      <DiffText diff={diff} empty={empty} />
    </DiffFile>
  )
}
