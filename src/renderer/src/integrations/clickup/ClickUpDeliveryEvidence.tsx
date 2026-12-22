import { Button, Group, Select, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import type { DeliveryPreview } from '../../../../shared/integrations/taskSources/publication'
import { AssistantMarkdown } from '../../components/AssistantMarkdown'
import { CollapsibleCard } from '../../components/CollapsibleCard'
import type { WorkItem } from '../../models/WorkItem'
import { buttonClass, inputClasses, secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import type { TaskSourceControls } from '../taskSources/useTaskSourceControls'

type TaskItem = TaskSourceSnapshot['items'][number]
function BlockerLinks({
  workItem,
  item,
  controls
}: {
  workItem: WorkItem
  item: TaskItem
  controls: TaskSourceControls
}): React.JSX.Element | null {
  const blockers = workItem.executionInput?.blockerWorkItemIds ?? []
  if (!blockers.length) return null
  const rows = blockers.map((id) => {
    const blocker = controls.snapshot?.items.find((candidate) => candidate.id === id)
    const link = item.task.dependencyLinks?.find(
      ({ blockerWorkItemId }) => blockerWorkItemId === id
    )
    const state = !blocker
      ? 'waiting for the blocker to be published'
      : link?.state === 'linked' && link.blockerTaskId === blocker.task.id
        ? 'linked'
        : link?.state === 'failed'
          ? `failed: ${link.error ?? 'unknown error'}`
          : 'not linked yet'
    return { id, name: blocker?.name ?? 'Unpublished Work Item', state }
  })
  return (
    <Stack gap={4} aria-label="ClickUp blocker links">
      <Text size="sm" fw={600}>
        Blocked by
      </Text>
      {rows.map((row) => (
        <Text key={row.id} size="sm" className="break-words">
          {row.name} · {row.state}
        </Text>
      ))}
      <Button
        className={`${secondaryClass} self-start`}
        disabled={controls.busy || rows.every(({ state }) => state === 'linked')}
        onClick={() =>
          void controls.track(() =>
            window.api.integrations.clickup.request({
              action: 'publishDependencies',
              projectId: item.projectId
            })
          )
        }
      >
        Link missing blockers
      </Button>
      <Text size="xs" className="!text-foreground-secondary">
        Execution readiness still depends on accepted prerequisite code, not ClickUp links.
      </Text>
    </Stack>
  )
}

function DeliveryReview({
  preview,
  controls,
  onClose
}: {
  preview: DeliveryPreview
  controls: TaskSourceControls
  onClose: () => void
}): React.JSX.Element {
  const post = async (): Promise<void> => {
    const reply = await controls.track(() =>
      window.api.integrations.clickup.request({ action: 'publishDelivery', preview })
    )
    if (reply.ok) onClose()
  }
  return (
    <Stack gap="xs">
      <div className="max-h-48 overflow-auto rounded bg-background-secondary p-3 text-sm break-words">
        <AssistantMarkdown content={preview.text} />
      </div>
      <Group gap="xs">
        <Button className={buttonClass} disabled={controls.busy} onClick={() => void post()}>
          Post delivery evidence
        </Button>
        <Button className={secondaryClass} disabled={controls.busy} onClick={onClose}>
          Cancel
        </Button>
      </Group>
    </Stack>
  )
}

function DeliveryForm({
  item,
  controls
}: {
  item: TaskItem
  controls: TaskSourceControls
}): React.JSX.Element {
  const statuses =
    controls.snapshot?.projects
      .find(({ id }) => id === item.projectId)
      ?.binding?.lists.find(({ id }) => id === item.task.listId)?.statuses ?? []
  const [status, setStatus] = useState<string | null>(null)
  const [preview, setPreview] = useState<DeliveryPreview | null>(null)
  const [error, setError] = useState('')
  const load = async (): Promise<void> => {
    const reply = await controls.track(() =>
      window.api.integrations.clickup.request({
        action: 'previewDelivery',
        workItemId: item.id,
        status
      })
    )
    setError(reply.ok ? '' : reply.error)
    if (reply.ok) setPreview(reply.deliveryPreview)
  }
  if (preview)
    return <DeliveryReview preview={preview} controls={controls} onClose={() => setPreview(null)} />
  return (
    <Stack gap="xs">
      <Select
        label="Business status update"
        placeholder="Keep current status"
        clearable
        data={statuses}
        value={status}
        onChange={setStatus}
        classNames={inputClasses}
        disabled={controls.busy}
      />
      <Button
        className={`${secondaryClass} self-start`}
        disabled={controls.busy}
        onClick={() => void load()}
      >
        Preview delivery evidence
      </Button>
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}

function DeliveryHistory({ item }: { item: TaskItem }): React.JSX.Element | null {
  const deliveries = item.task.deliveries ?? []
  if (!deliveries.length) return null
  return (
    <Stack gap={4}>
      {deliveries.map(({ preview, state, error }) => (
        <Text key={preview.marker} size="xs" className="!text-foreground-secondary break-words">
          {preview.marker} · {state}
          {error ? ` · ${error}` : ''}
        </Text>
      ))}
    </Stack>
  )
}

export function ClickUpDeliveryEvidence({
  workItem,
  item,
  controls
}: {
  workItem: WorkItem
  item: TaskItem
  controls: TaskSourceControls
}): React.JSX.Element {
  return (
    <CollapsibleCard title="ClickUp delivery">
      <Stack gap="sm">
        <BlockerLinks workItem={workItem} item={item} controls={controls} />
        <DeliveryForm item={item} controls={controls} />
        <DeliveryHistory item={item} />
        <Text size="xs" className="!text-foreground-secondary">
          Delivery evidence is posted as a ClickUp comment. Nothing is merged, accepted, or closed
          automatically.
        </Text>
      </Stack>
    </CollapsibleCard>
  )
}
