import { Stack, Text } from '@mantine/core'
import type { ReactNode } from 'react'
import type {
  SpecificationRecord,
  SpecificationRecordChange
} from '../../../../../shared/ideas/specificationChangeList'
import type { ComparisonSide } from '../ChangedText'
import { changeNote } from './changeNote'
import { changeSide, recordKey } from './changedRecord'

/** One side of a compared record, with notes about changes that its text does not show. */
export function ComparedRecord({
  recordId,
  side,
  changes,
  children,
  ...stackProps
}: {
  recordId: SpecificationRecord['id']
  side: ComparisonSide
  changes: SpecificationRecordChange[]
  children: ReactNode
  gap?: number
  pl?: string
}): React.JSX.Element {
  const notes = new Set(
    changes
      .filter((change) => change.record.id === recordId && changeSide(change) === side)
      .flatMap((change) => changeNote(change) ?? [])
  )
  return (
    <Stack gap={2} {...stackProps} data-compared-record={recordKey(side, recordId)}>
      {[...notes].map((note) => (
        <Text key={note} size="xs" className="!text-foreground-secondary">
          {note}
        </Text>
      ))}
      {children}
    </Stack>
  )
}
