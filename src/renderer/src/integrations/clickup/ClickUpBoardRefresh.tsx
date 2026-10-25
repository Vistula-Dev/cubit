import { Button, Group, Text } from '@mantine/core'
import { buttonClass, secondaryClass, useClickUp } from './useClickUp'

export function ClickUpBoardRefresh({
  projectId,
  onConnect
}: {
  projectId: string
  onConnect: () => void
}): React.JSX.Element | null {
  const { snapshot, busy, error, run } = useClickUp()
  if (!snapshot) return null
  if (!snapshot.projects.find(({ id }) => id === projectId)?.binding)
    return snapshot.account ? (
      <Group>
        <Text size="sm" className="!text-foreground-secondary">
          ClickUp is not connected to this Project.
        </Text>
        <Button className={buttonClass} size="compact-sm" onClick={onConnect}>
          Connect ClickUp
        </Button>
      </Group>
    ) : null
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
