import { Text } from '@mantine/core'
import { specificationDiff, type SpecificationChange } from './specificationDiff'

export type ComparisonSide = 'before' | 'after'
const changeClasses: Record<SpecificationChange, string> = {
  unchanged: '',
  removed: 'bg-danger/40',
  added: 'bg-kanban-done/40',
  edited: 'bg-kanban-planning/40'
}

/** One version of a text, with its differences from the other version highlighted. */
export function ChangedText({
  before,
  after,
  side,
  bold = false
}: {
  before: string
  after: string
  side: ComparisonSide
  bold?: boolean
}): React.JSX.Element {
  const parts = specificationDiff(before, after)[side]
  return (
    <Text fw={bold ? 600 : undefined} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {parts.length
        ? parts.map((part, index) => (
            <span key={index} data-change={part.change} className={changeClasses[part.change]}>
              {part.text}
            </span>
          ))
        : 'None'}
    </Text>
  )
}

export function ComparisonLegend(): React.JSX.Element {
  return (
    <Text size="xs" className="!text-foreground-secondary">
      Removed: <span className="bg-danger/40 !text-foreground">red</span> · Added:{' '}
      <span className="bg-kanban-done/40 !text-foreground">green</span> · Edited:{' '}
      <span className="bg-kanban-planning/40 !text-foreground">yellow</span>
    </Text>
  )
}
