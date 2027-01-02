import { Badge, Button, Group, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import { ArrowRightIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { ExecutionInput } from '../../../../shared/ideas/executionInput'
import type { IdeaSource, SpecificationRevision } from '../../../../shared/ideas/ideas'
import { formatCriterionNumber } from '../../../../shared/ideas/specificationIds'
import { withoutExcludedScope } from '../../../../shared/ideas/scopeExclusions'
import {
  specificationImpact,
  specificationImpactLabel,
  uncoveredSpecificationScope,
  type SpecificationImpactResult,
  type UncoveredScopeItem
} from '../../../../shared/ideas/specificationImpact'
import type { WorkItem } from '../../models/WorkItem'
import { buttonClass } from '../controlClasses'
import { SourceLinks } from './IdeaSources'
import type { IdeaWorkspaceProps } from './ideaViewProps'
import {
  ImpactBadge,
  SnapshotChip,
  SnapshotModalHost,
  WorkItemImpactDetails,
  type AcceptedSnapshot,
  type ReferenceReplacementSelection
} from './WorkItemImpactDetails'

export interface AcceptedWorkProps extends IdeaWorkspaceProps {
  workItems: WorkItem[]
  conversationId: string
  onOpenWorkItem: (id: string) => void
  onSource: (source: IdeaSource) => void
  onReviewBreakdown: () => void
}

function workItemHasStarted(item: WorkItem): boolean {
  return Boolean(item.workspace || item.implementationRuns.length)
}

function deliveryStatus(item: WorkItem): string {
  if (item.lifecycleState === 'completed') return 'Delivered'
  if (workItemHasStarted(item)) return 'Active'
  return item.lifecycleState === 'draft' ? 'Proposed' : 'Queued'
}

function revisionSummary(
  acceptedNumber: number | string,
  revision: SpecificationRevision,
  input: ExecutionInput,
  impact: SpecificationImpactResult
): string {
  if (input.specificationRevisionId === revision.id && impact.classification === 'unchanged')
    return 'Current accepted specification'
  switch (impact.classification) {
    case 'unchanged':
      return `Accepted under revision ${acceptedNumber}. Revision ${revision.number} leaves this item unchanged.`
    case 'wording_or_evidence_only':
      return `Accepted under revision ${acceptedNumber}. Revision ${revision.number} changes only wording or evidence.`
    case 'scope_changed':
      return `Accepted under revision ${acceptedNumber}. Revision ${revision.number} asks for more.`
    case 'needs_assessment':
      return `Accepted under revision ${acceptedNumber}. Revision ${revision.number} changed shared context and needs your assessment.`
    case 'reference_removed':
      return `Accepted under revision ${acceptedNumber}. Revision ${revision.number} removed a referenced record.`
  }
}

function useAdoptSpecification(
  props: Pick<AcceptedWorkProps, 'idea' | 'state' | 'conversationId'>,
  itemId: string,
  inputId: string,
  revisionId: string,
  started: boolean
): { pending: boolean; adopt: (replacements?: ReferenceReplacementSelection) => Promise<void> } {
  const [pending, setPending] = useState(false)
  const adopt = async (replacements?: ReferenceReplacementSelection): Promise<void> => {
    setPending(true)
    await props.state
      .request({
        action: 'adoptSpecification',
        ideaId: props.idea.id,
        workItemId: itemId,
        revisionId,
        inputId,
        mode: started ? 'followUp' : 'adopt',
        conversationId: props.conversationId,
        ...(replacements ? { replacements } : {})
      })
      .finally(() => {
        setPending(false)
      })
  }
  return { pending, adopt }
}

function WorkItemImpactHeader({
  item,
  input,
  revision,
  idea,
  impact,
  onOpenWorkItem
}: Pick<AcceptedWorkProps, 'idea' | 'onOpenWorkItem'> & {
  item: WorkItem
  input: ExecutionInput
  revision: SpecificationRevision
  impact: SpecificationImpactResult
}): React.JSX.Element {
  const source = idea.revisions.find(({ id }) => id === input.specificationRevisionId)
  const acceptedNumber = source?.number ?? input.specificationRevisionId
  return (
    <Stack gap={4}>
      <UnstyledButton
        aria-label={`Open Work Item: ${item.name}`}
        className="flex w-full items-center justify-between gap-2 rounded text-left hover:underline focus-visible:ring-1 focus-visible:ring-foreground"
        onClick={() => onOpenWorkItem(item.id)}
      >
        <Text fw={600} className="min-w-0 break-words">
          {item.name}
        </Text>
        <ArrowRightIcon aria-hidden className="shrink-0 text-foreground-secondary" size={18} />
      </UnstyledButton>
      <Group gap="xs">
        <Badge className="!bg-foreground-secondary/20 !text-foreground !normal-case">
          Specification revision {acceptedNumber}
        </Badge>
        <ImpactBadge classification={impact.classification} />
        <Text size="sm" className="!text-foreground-secondary">
          {deliveryStatus(item)} · {item.lifecycleState}
        </Text>
      </Group>
      <Text size="sm" className="!text-foreground-secondary">
        {revisionSummary(acceptedNumber, revision, input, impact)}
      </Text>
    </Stack>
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
    <Stack gap="xs">
      <Text size="sm">
        {started
          ? 'Original execution scope and history stay intact. Create a follow-up for the changed scope.'
          : 'Adopting replaces the accepted input and clears superseded plans before execution.'}
      </Text>
      <Button className={`${buttonClass} self-start`} disabled={disabled} onClick={onAdopt}>
        {started ? 'Create follow-up with reviewed scope' : 'Adopt reviewed specification'}
      </Button>
    </Stack>
  )
}

function WorkItemImpactCard({
  item,
  input,
  revision,
  ...props
}: AcceptedWorkProps & {
  item: WorkItem
  input: ExecutionInput
  revision: SpecificationRevision
}): React.JSX.Element {
  const impact = specificationImpact(input, revision)
  const started = workItemHasStarted(item)
  const { pending, adopt } = useAdoptSpecification(props, item.id, input.id, revision.id, started)
  const disabled = pending || props.idea.archived || !revision.reviewedAt
  const canAdoptDirectly =
    impact.classification === 'scope_changed' || impact.classification === 'needs_assessment'
  return (
    <Stack
      component="article"
      aria-label={`Accepted work item: ${item.name}`}
      gap="xs"
      className="rounded border border-foreground-secondary/40 p-3"
    >
      <WorkItemImpactHeader
        item={item}
        input={input}
        revision={revision}
        idea={props.idea}
        impact={impact}
        onOpenWorkItem={props.onOpenWorkItem}
      />
      <WorkItemImpactDetails
        idea={props.idea}
        workItemName={item.name}
        input={input}
        revision={revision}
        impact={impact}
        started={started}
        disabled={disabled}
        conversations={props.conversations}
        onSource={props.onSource}
        onReviewBreakdown={props.onReviewBreakdown}
        onAdoptWithReplacement={(replacements) => void adopt(replacements)}
      />
      {canAdoptDirectly && (
        <ImpactAction started={started} disabled={disabled} onAdopt={() => void adopt()} />
      )}
    </Stack>
  )
}

function UncoveredScopeRow({
  item,
  revision,
  conversations,
  onSource
}: Pick<AcceptedWorkProps, 'conversations' | 'onSource'> & {
  item: UncoveredScopeItem
  revision: SpecificationRevision
}): React.JSX.Element {
  const subtitle = `Revision ${revision.number} · Reviewed`
  const snapshot: AcceptedSnapshot =
    item.record === 'requirement'
      ? {
          kind: 'requirement',
          title: 'Uncovered requirement',
          subtitle,
          text: item.text,
          acceptanceCriteria: item.acceptanceCriteria,
          sources: item.sources
        }
      : {
          kind: 'decision',
          title: 'Uncovered decision',
          subtitle,
          text: item.text,
          sources: item.sources
        }
  return (
    <Stack gap={4} className="rounded border border-foreground-secondary/30 bg-background p-2">
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" fw={600} className="min-w-0 break-words">
          {item.text}
        </Text>
        <SnapshotChip label="View snapshot" snapshot={snapshot} />
      </Group>
      {item.acceptanceCriteria.map((criterion) => (
        <Text key={criterion.id} size="xs" className="!text-foreground-secondary">
          • {formatCriterionNumber(criterion.number)} {criterion.text}
        </Text>
      ))}
      {item.sources.length > 0 && (
        <SourceLinks sources={item.sources} conversations={conversations} onSource={onSource} />
      )}
    </Stack>
  )
}

function NewScopeSection({
  uncovered,
  revision,
  conversations,
  onSource,
  onReviewBreakdown
}: Pick<AcceptedWorkProps, 'conversations' | 'onSource' | 'onReviewBreakdown'> & {
  uncovered: UncoveredScopeItem[]
  revision: SpecificationRevision
}): React.JSX.Element | null {
  if (!uncovered.length) return null
  return (
    <Stack
      component="section"
      aria-label="New scope without work"
      gap="xs"
      className="rounded border border-kanban-running/60 bg-kanban-running/10 p-3"
    >
      <Group justify="space-between" gap="xs">
        <Title order={4} size="sm">
          {specificationImpactLabel('new_scope_without_work')}
        </Title>
        <ImpactBadge
          classification="new_scope_without_work"
          label={`${uncovered.length} uncovered`}
        />
      </Group>
      <Text size="sm">
        Revision {revision.number} adds scope that no accepted Work Item covers. Create a new
        breakdown for it without attaching it to existing Work Items.
      </Text>
      {uncovered.map((item) => (
        <UncoveredScopeRow
          key={`${item.record}:${item.recordId}`}
          item={item}
          revision={revision}
          conversations={conversations}
          onSource={onSource}
        />
      ))}
      <Button className={`${buttonClass} self-start`} onClick={onReviewBreakdown}>
        Review new breakdown
      </Button>
    </Stack>
  )
}

export function AcceptedWork(props: AcceptedWorkProps): React.JSX.Element | null {
  const reviewed = props.idea.revisions.findLast((item) => Boolean(item.reviewedAt))
  const revision = reviewed && withoutExcludedScope(props.idea, reviewed)
  const latest = props.idea.revisions.at(-1)
  const items = props.workItems.flatMap((item) =>
    item.executionInput?.ideaId === props.idea.id ? [{ item, input: item.executionInput }] : []
  )
  if (!revision || !items.length) return null
  const acceptedBreakdown = props.idea.breakdowns?.findLast(
    (breakdown) => breakdown.specificationRevisionId === revision.id && Boolean(breakdown.batch)
  )
  const uncovered = uncoveredSpecificationScope(
    revision,
    items.map(({ input }) => input),
    acceptedBreakdown?.content.deferrals
  )
  return (
    <SnapshotModalHost conversations={props.conversations} onSource={props.onSource}>
      <Stack>
        <Title order={3}>Accepted work</Title>
        {latest && latest.id !== revision.id && (
          <Text size="sm" className="!text-foreground-secondary">
            Comparing against reviewed revision {revision.number}. Revision {latest.number} is an
            unreviewed draft.
          </Text>
        )}
        <NewScopeSection
          uncovered={uncovered}
          revision={revision}
          conversations={props.conversations}
          onSource={props.onSource}
          onReviewBreakdown={props.onReviewBreakdown}
        />
        {items.map(({ item, input }) => (
          <WorkItemImpactCard
            key={`${item.id}:${input.id}`}
            {...props}
            item={item}
            input={input}
            revision={revision}
          />
        ))}
      </Stack>
    </SnapshotModalHost>
  )
}
