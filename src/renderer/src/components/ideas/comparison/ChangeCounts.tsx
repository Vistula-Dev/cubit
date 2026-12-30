import { Button, Group } from '@mantine/core'
import type {
  SpecificationChangeKind,
  SpecificationRecordChange
} from '../../../../../shared/ideas/specificationChangeList'
import { secondaryClass } from '../../controlClasses'

const kinds: SpecificationChangeKind[] = ['added', 'edited', 'removed', 'moved']

/** How many changes of each kind there are. A count opens the first of them. */
export function ChangeCounts({
  changes,
  onOpen
}: {
  changes: SpecificationRecordChange[]
  onOpen: (change: SpecificationRecordChange) => void
}): React.JSX.Element {
  return (
    <Group gap="xs" role="group" aria-label="Changes between the revisions">
      {kinds.map((kind) => {
        const matching = changes.filter((change) => change.kind === kind)
        return (
          <Button
            key={kind}
            size="compact-sm"
            className={secondaryClass}
            disabled={!matching.length}
            onClick={() => onOpen(matching[0])}
          >
            {matching.length} {kind}
          </Button>
        )
      })}
    </Group>
  )
}
