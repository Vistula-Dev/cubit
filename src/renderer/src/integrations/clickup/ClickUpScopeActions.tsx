import { Button, Group, Text } from '@mantine/core'
import type { TaskEdit } from '../../../../shared/integrations/taskSources/metadata'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import type { TaskSourceControls } from '../taskSources/useTaskSourceControls'

type TaskItem = TaskSourceSnapshot['items'][number]
type Proposal = NonNullable<TaskItem['task']['pendingScope']>

function restoreCommand(item: TaskItem, proposal: Proposal): TaskEdit {
  return {
    action: 'edit',
    workItemId: item.id,
    association: {
      taskId: item.task.id,
      accountId: item.task.accountId,
      listId: item.task.listId
    },
    baseline: { name: item.name, description: item.description, status: item.task.status },
    name: item.name,
    description: proposal.baseline
  }
}

export function ClickUpScopeActions({
  item,
  proposal,
  fromIdea,
  controls
}: {
  item: TaskItem
  proposal: Proposal
  fromIdea: boolean
  controls: TaskSourceControls
}): React.JSX.Element {
  const resolve = (resolution: 'dismiss' | 'attachToIdea' | 'followUp'): void =>
    void controls.track(() =>
      window.api.integrations.clickup.request({
        action: 'resolveScope',
        workItemId: item.id,
        detectedAt: proposal.detectedAt,
        resolution
      })
    )
  return (
    <>
      <Group gap="xs">
        <Button
          className={buttonClass}
          disabled={controls.busy}
          onClick={() => resolve(fromIdea ? 'attachToIdea' : 'followUp')}
        >
          {fromIdea ? 'Attach to Idea for specification review' : 'Create follow-up Work Item'}
        </Button>
        <Button
          className={secondaryClass}
          disabled={controls.busy || Boolean(item.task.pendingEdit)}
          onClick={() => void controls.run(restoreCommand(item, proposal))}
        >
          Restore previous description in ClickUp
        </Button>
        <Button
          className={secondaryClass}
          disabled={controls.busy}
          onClick={() => resolve('dismiss')}
        >
          Dismiss change
        </Button>
      </Group>
      <Text size="xs" className="!text-foreground-secondary">
        Accepted scope and any active attempt keep their current input whichever you choose.
      </Text>
    </>
  )
}
