import { Button, Group, Text } from '@mantine/core'
import { secondaryClass, useClickUp } from './useClickUp'

export function ClickUpBoardRefresh({
  projectId
}: {
  projectId: string
}): React.JSX.Element | null {
  const { snapshot, busy, error, run } = useClickUp()
  if (!snapshot?.projects.find(({ id }) => id === projectId)?.binding) return null
  return (
    <Group>
      <Button
        className={secondaryClass}
        disabled={busy}
        loading={busy}
        onClick={() => void run({ action: 'refresh', projectId })}
      >
        Refresh ClickUp board
      </Button>
      {error && <Text role="alert">{error}</Text>}
    </Group>
  )
}
