import { useTaskSource } from './taskSourceContext'
import { Button, Group, Popover, ScrollArea, Select, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { buttonClass, inputClasses, secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import { UpdatePermission } from '../clickup/UpdatePermission'
import { useTaskSourceControls, type TaskSourceControls } from './useTaskSourceControls'

type TaskItem = TaskSourceSnapshot['items'][number]
interface NoticeProps {
  item: TaskItem
  snapshot: TaskSourceSnapshot
  run: TaskSourceControls['run']
  busy: boolean
}

function RoutingDecision({ item, snapshot, run, busy }: NoticeProps): React.JSX.Element {
  const [projectId, setProjectId] = useState<string | null>(item.projectId)
  return (
    <Stack gap="xs">
      <Select
        classNames={inputClasses}
        label="Destination Project"
        value={projectId}
        onChange={setProjectId}
        data={snapshot.projects
          .filter(
            ({ binding }) =>
              binding?.accountId === item.task.accountId &&
              binding.lists.some(({ id }) => item.task.listIds.includes(id))
          )
          .map(({ id, name }) => ({ value: id, label: name }))}
      />
      <Button
        className={buttonClass}
        disabled={busy || !projectId}
        onClick={() => void run({ action: 'route', workItemId: item.id, projectId: projectId! })}
      >
        Choose Project
      </Button>
    </Stack>
  )
}

function AssignmentDecision({ item, run, busy }: NoticeProps): React.JSX.Element {
  return (
    <Group>
      <Button
        className={buttonClass}
        disabled={busy || item.task.availability === 'unavailable'}
        onClick={() => void run({ action: 'resolve', workItemId: item.id, resolution: 'keep' })}
      >
        {item.archivedAt ? 'Restore locally' : 'Keep working'}
      </Button>
      <Button
        className={secondaryClass}
        disabled={busy}
        onClick={() => void run({ action: 'refresh', workItemId: item.id })}
      >
        Refresh task
      </Button>
      <Button
        className={secondaryClass}
        disabled={busy || !!item.archivedAt}
        onClick={() => void run({ action: 'resolve', workItemId: item.id, resolution: 'archive' })}
      >
        Stop and archive locally
      </Button>
    </Group>
  )
}

export function TaskNotice({ item, snapshot, run, busy }: NoticeProps): React.JSX.Element | null {
  if (!item.task.notice && !item.task.writeError && !item.archivedAt) return null
  return (
    <Stack gap="xs" className="border border-foreground-secondary/30 rounded p-3">
      <Text fw={600}>{item.name}</Text>
      <Text size="sm" role="status">
        {item.task.notice ||
          item.task.writeError ||
          'Archived locally; development history preserved.'}
      </Text>
      {item.task.availability === 'conflict' ? (
        <RoutingDecision {...{ item, snapshot, run, busy }} />
      ) : (
        <AssignmentDecision {...{ item, snapshot, run, busy }} />
      )}
    </Stack>
  )
}

export function TaskSourceNotices(): React.JSX.Element | null {
  const { vendor, label } = useTaskSource()
  const { snapshot, busy, error, run } = useTaskSourceControls()
  const items =
    snapshot?.items.filter(
      ({ task, archivedAt }) => task.notice || task.writeError || archivedAt
    ) ?? []
  const asking = snapshot?.projects.filter((project) => project.awaitsStageUpdateAnswer) ?? []
  const message = error || snapshot?.refreshError
  const count = items.length + asking.length + (message ? 1 : 0)
  if (!snapshot || !count) return null
  return (
    <div
      className={
        vendor === 'github' ? 'fixed bottom-16 right-4 z-50' : 'fixed bottom-4 right-4 z-50'
      }
    >
      <Popover position="top-end" width="min(420px, calc(100vw - 32px))">
        <Popover.Target>
          <Button className={buttonClass}>
            {label} notices ({count})
          </Button>
        </Popover.Target>
        <Popover.Dropdown className="!bg-background !text-foreground !border-foreground-secondary/30">
          <ScrollArea.Autosize mah="60vh">
            <Stack gap="sm">
              {message && <Text role="alert">{message}</Text>}
              {snapshot.nextRefreshAt && (
                <Text size="xs">
                  Request budget resets: {new Date(snapshot.nextRefreshAt).toLocaleTimeString()}
                </Text>
              )}
              {asking.map(({ id }) => (
                <UpdatePermission key={id} projectId={id} unframed {...{ snapshot, run, busy }} />
              ))}
              {items.map((item) => (
                <TaskNotice key={item.id} {...{ item, snapshot, run, busy }} />
              ))}
            </Stack>
          </ScrollArea.Autosize>
        </Popover.Dropdown>
      </Popover>
    </div>
  )
}
