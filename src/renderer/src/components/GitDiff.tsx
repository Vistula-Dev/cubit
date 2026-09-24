import { Text } from '@mantine/core'
import { parseGitDiff, type GitDiffLine } from '../utils/parseGitDiff'

const lineStyles: Record<GitDiffLine['kind'], string> = {
  file: 'border-t border-foreground-secondary bg-background-secondary font-semibold',
  hunk: 'bg-kanban-running/20',
  addition: 'bg-kanban-done/20',
  deletion: 'bg-danger/20',
  context: '',
  metadata: 'text-foreground-secondary'
}

function DiffRow({ line }: { line: GitDiffLine }): React.JSX.Element {
  return (
    <div
      className={`grid min-w-full w-max grid-cols-[3rem_3rem_minmax(max-content,1fr)] ${lineStyles[line.kind]}`}
    >
      <span
        aria-hidden
        className="select-none border-r border-foreground-secondary/30 px-2 text-right text-foreground-secondary"
      >
        {line.oldLine}
      </span>
      <span
        aria-hidden
        className="select-none border-r border-foreground-secondary/30 px-2 text-right text-foreground-secondary"
      >
        {line.newLine}
      </span>
      <code className="px-2">{line.content || ' '}</code>
    </div>
  )
}

export default function GitDiff({
  diff,
  empty
}: {
  diff: string
  empty: string
}): React.JSX.Element {
  if (!diff.trim()) return <Text size="sm">{empty}</Text>
  return (
    <div
      aria-label="Git diff"
      className="overflow-x-auto rounded-md border border-foreground-secondary bg-background py-1 text-xs"
      role="region"
    >
      {parseGitDiff(diff).map((line, index) => (
        <DiffRow key={`${index}-${line.content}`} line={line} />
      ))}
    </div>
  )
}
