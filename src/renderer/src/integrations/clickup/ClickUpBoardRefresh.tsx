import { Button, Group, Text } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { secondaryClass } from '../../components/controlClasses'
import { useTaskSourceControls } from '../taskSources/useTaskSourceControls'

export function ClickUpBoardRefresh({
  projectId
}: {
  projectId: string
}): React.JSX.Element | null {
  const { snapshot, busy, error, run } = useTaskSourceControls('clickup')
  if (!snapshot?.projects.find(({ id }) => id === projectId)?.binding?.lists.length) return null
  return (
    <Group>
      <Button
        className={secondaryClass}
        leftSection={<ArrowClockwiseIcon aria-hidden size={18} />}
        disabled={busy}
        loading={busy}
        onClick={() => void run({ action: 'refresh', projectId })}
      >
        ClickUp
      </Button>
      {error && <Text role="alert">{error}</Text>}
    </Group>
  )
}
