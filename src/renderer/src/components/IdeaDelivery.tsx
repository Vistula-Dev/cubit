import { Badge, Button, Group, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import { ArrowRightIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { specificationImpact } from '../../../shared/specificationImpact'
import type { SpecificationRevision } from '../../../shared/ideas'
import type { WorkItem } from '../models/WorkItem'
import type { IdeaWorkspaceContext } from './IdeaWorkspaceContext'
import { ideaButtonClass } from '../utils/ideaForms'
import IdeaBreakdown from './IdeaBreakdown'
import { IdeaClickUp } from '../integrations/clickup/IdeaClickUp'

interface DeliveryProps extends IdeaWorkspaceContext {
  workItems: WorkItem[]
  conversationId: string
  onOpenWorkItem: (id: string) => void
}
function WorkItemImpactSummary({
  item,
  revision,
  idea,
  changed
}: Pick<DeliveryProps, 'idea'> & {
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
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600} className="min-w-0 break-words">
          {item.name}
        </Text>
        <ArrowRightIcon aria-hidden className="shrink-0 text-foreground-secondary" size={18} />
      </Group>
      <Group gap="xs">
        <Badge className="!bg-foreground-secondary/20 !text-foreground !normal-case">
          Specification revision {source?.number ?? input.specificationRevisionId}
        </Badge>
        <Text size="sm" className="!text-foreground-secondary">
          {delivery} · {item.lifecycleState}
        </Text>
      </Group>
      <Text size="sm" className="!text-foreground-secondary">
        {input.specificationRevisionId === revision.id
          ? 'Current accepted specification'
          : changed
            ? 'Accepted scope changed'
            : 'Scope unchanged · existing input remains valid'}
      </Text>
    </>
  )
}
function ImpactAction({
  started,
  disabled,
  onAdopt
}: {
  started: boolean
  disabled: boolean
  onAdopt: () => void
}): React.JSX.Element {
  return (
    <>
      <Text size="sm">
        {started
          ? 'Original execution scope and history stay intact. Create a follow-up for the changed scope.'
          : 'Adopting replaces the accepted input and clears superseded plans before execution.'}
      </Text>
      <Button
        className={`${ideaButtonClass} relative z-10 self-start`}
        disabled={disabled}
        onClick={onAdopt}
      >
        {started ? 'Create follow-up with reviewed scope' : 'Adopt reviewed specification'}
      </Button>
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
    <Stack
      gap="xs"
      className="relative rounded border border-foreground-secondary/40 p-3 hover:bg-background-secondary/60"
    >
      <UnstyledButton
        aria-label={`Open Work Item: ${item.name}`}
        className="absolute inset-0 rounded focus-visible:ring-1 focus-visible:ring-foreground"
        onClick={() => props.onOpenWorkItem(item.id)}
      />
      <WorkItemImpactSummary item={item} revision={revision} idea={props.idea} changed={changed} />
      {changed && (
        <ImpactAction
          started={started}
          disabled={pending || props.idea.archived || !revision.reviewedAt}
          onAdopt={() => void adopt()}
        />
      )}
    </Stack>
  )
}
function SpecificationImpact(props: DeliveryProps): React.JSX.Element | null {
  const revision = props.idea.revisions.at(-1)
  const items = props.workItems.filter((item) => item.executionInput?.ideaId === props.idea.id)
  if (!revision || !items.length) return null
  return (
    <Stack>
      <Title order={3}>Accepted work</Title>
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
      <IdeaClickUp idea={props.idea} state={props.state} />
      <SpecificationImpact {...props} />
    </Stack>
  )
}
