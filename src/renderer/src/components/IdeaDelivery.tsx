import { Button, Group, Stack, Text, Title } from '@mantine/core'
import { useState } from 'react'
import { specificationImpact } from '../../../shared/specificationImpact'
import type { SpecificationRevision } from '../../../shared/ideas'
import type { WorkItem } from '../models/WorkItem'
import type { IdeaWorkspaceContext } from './IdeaWorkspaceContext'
import { ideaButtonClass } from '../utils/ideaForms'
import IdeaBreakdown from './IdeaBreakdown'

interface DeliveryProps extends IdeaWorkspaceContext {
  workItems: WorkItem[]
  conversationId: string
  onOpenWorkItem: (id: string) => void
}
function WorkItemImpactSummary({
  item,
  revision,
  idea,
  changed,
  onOpenWorkItem
}: Pick<DeliveryProps, 'idea' | 'onOpenWorkItem'> & {
  item: WorkItem
  revision: SpecificationRevision
  changed: boolean
}): React.JSX.Element {
  const input = item.executionInput!
  const source = idea.revisions.find(({ id }) => id === input.specificationRevisionId)
  const delivery =
    item.lifecycleState === 'completed'
      ? 'Delivered'
      : item.workspace || item.implementationRuns.length
        ? 'Active'
        : item.lifecycleState === 'draft'
          ? 'Proposed'
          : 'Queued'
  return (
    <>
      <Group>
        <Button className={ideaButtonClass} onClick={() => onOpenWorkItem(item.id)}>
          {item.name}
        </Button>
        <Text size="sm">
          {input.specificationRevisionId === revision.id
            ? 'Current accepted specification'
            : changed
              ? 'Accepted scope changed'
              : 'Scope unchanged · existing input remains valid'}
        </Text>
      </Group>
      <Text size="sm">
        {delivery} · {item.lifecycleState} · source specification revision{' '}
        {source?.number ?? input.specificationRevisionId}
      </Text>
    </>
  )
}
function WorkItemImpact({
  item,
  revision,
  ...props
}: DeliveryProps & { item: WorkItem; revision: SpecificationRevision }): React.JSX.Element {
  const [pending, setPending] = useState(false)
  const input = item.executionInput!
  const changed = specificationImpact(input, revision)
  const started = Boolean(item.workspace || item.implementationRuns.length)
  const adopt = async (): Promise<void> => {
    setPending(true)
    try {
      await props.state.request({
        action: 'adoptSpecification',
        ideaId: props.idea.id,
        workItemId: item.id,
        revisionId: revision.id,
        inputId: input.id,
        mode: started ? 'followUp' : 'adopt',
        conversationId: props.conversationId
      })
    } finally {
      setPending(false)
    }
  }
  return (
    <Stack gap="xs" className="rounded border border-foreground-secondary/40 p-3">
      <WorkItemImpactSummary
        item={item}
        revision={revision}
        idea={props.idea}
        changed={changed}
        onOpenWorkItem={props.onOpenWorkItem}
      />
      {changed && (
        <>
          <Text size="sm">
            {started
              ? 'Original execution scope and history stay intact. Create a follow-up for the changed scope.'
              : 'Adopting replaces the accepted input and clears superseded plans before execution.'}
          </Text>
          <Button
            className={`${ideaButtonClass} self-start`}
            disabled={pending || props.idea.archived}
            onClick={() => void adopt()}
          >
            {started ? 'Create follow-up with reviewed scope' : 'Adopt reviewed specification'}
          </Button>
        </>
      )}
    </Stack>
  )
}
function SpecificationImpact(props: DeliveryProps): React.JSX.Element | null {
  const revision = props.idea.revisions.at(-1)
  const items = props.workItems.filter((item) => item.executionInput?.ideaId === props.idea.id)
  if (!revision?.reviewedAt || !items.length) return null
  return (
    <Stack>
      <Title order={3}>Accepted work and specification impact</Title>
      {items.map((item) => (
        <WorkItemImpact
          key={`${item.id}:${item.executionInput?.id}`}
          {...props}
          item={item}
          revision={revision}
        />
      ))}
    </Stack>
  )
}
export default function IdeaDelivery(props: DeliveryProps): React.JSX.Element {
  return (
    <Stack mt="xl">
      <IdeaBreakdown {...props} />
      <SpecificationImpact {...props} />
    </Stack>
  )
}
