import { Badge, Button, Group, Modal, Select, Stack, Text, Title } from '@mantine/core'
import { EyeIcon } from '@phosphor-icons/react'
import { createContext, useContext, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { ExecutionInput } from '../../../../shared/ideas/executionInput'
import type { BreakdownRevision } from '../../../../shared/ideas/ideaDelivery'
import type { IdeaCriterion } from '../../../../shared/ideas/ideaEvidence'
import type {
  Idea,
  IdeaSource,
  SpecificationContent,
  SpecificationRevision
} from '../../../../shared/ideas/ideas'
import { formatCriterionNumber } from '../../../../shared/ideas/specificationIds'
import {
  specificationImpactLabel,
  specificationImpactTriggerLabels,
  type SpecificationImpactClassification,
  type SpecificationImpactDifference,
  type SpecificationImpactResult
} from '../../../../shared/ideas/specificationImpact'
import { buttonClass, inputClasses, secondaryClass } from '../controlClasses'
import { SourceLinks } from './IdeaSources'
import { SpecificationDocument } from './SpecificationDocument'
import { specificationDiff, type SpecificationChange } from './specificationDiff'

export type ReferenceReplacementSelection = {
  requirements: Record<string, string>
  decisions: Record<string, string>
}

export type AcceptedSnapshot =
  | {
      kind: 'specification'
      title: string
      subtitle: string
      content: SpecificationContent
      questions: Idea['questions']
      decisions: SpecificationRevision['decisions']
    }
  | {
      kind: 'breakdown'
      title: string
      subtitle: string
      breakdown: BreakdownRevision
      revision?: SpecificationRevision
    }
  | {
      kind: 'ticket'
      title: string
      subtitle: string
      input: ExecutionInput
    }
  | {
      kind: 'requirement'
      title: string
      subtitle: string
      text: string
      acceptanceCriteria: IdeaCriterion[]
      sources: IdeaSource[]
    }
  | {
      kind: 'decision'
      title: string
      subtitle: string
      text: string
      sources: IdeaSource[]
    }

const diffHighlight: Record<SpecificationChange, string> = {
  unchanged: '',
  removed: 'bg-danger/40',
  added: 'bg-kanban-done/40',
  edited: 'bg-kanban-planning/40'
}

const impactBadgeClass: Record<SpecificationImpactClassification, string> = {
  unchanged: '!bg-foreground-secondary/20 !text-foreground !normal-case',
  wording_or_evidence_only: '!bg-kanban-done/40 !text-foreground !normal-case',
  needs_assessment: '!bg-kanban-planning/40 !text-foreground !normal-case',
  scope_changed: '!bg-kanban-review/40 !text-foreground !normal-case',
  reference_removed: '!bg-danger/40 !text-foreground !normal-case',
  new_scope_without_work: '!bg-kanban-running/40 !text-foreground !normal-case'
}

const OpenSnapshotContext = createContext<(snapshot: AcceptedSnapshot) => void>(() => {})

function shortLabel(text: string): string {
  return text.length > 42 ? `${text.slice(0, 41)}…` : text
}

function replacementKey(
  record: SpecificationImpactDifference['record']
): 'requirements' | 'decisions' {
  return record === 'requirement' ? 'requirements' : 'decisions'
}

export function ImpactBadge({
  classification,
  size,
  label
}: {
  classification: SpecificationImpactClassification
  size?: 'xs' | 'sm'
  label?: string
}): React.JSX.Element {
  return (
    <Badge size={size} className={impactBadgeClass[classification]}>
      {label ?? specificationImpactLabel(classification)}
    </Badge>
  )
}

export function SnapshotChip({
  label,
  snapshot
}: {
  label: string
  snapshot: AcceptedSnapshot
}): React.JSX.Element {
  const openSnapshot = useContext(OpenSnapshotContext)
  return (
    <Button
      size="xs"
      variant="default"
      className={`${secondaryClass} shrink-0 !border-foreground-secondary/40`}
      leftSection={<EyeIcon aria-hidden size={14} />}
      onClick={() => openSnapshot(snapshot)}
    >
      {label}
    </Button>
  )
}

function BreakdownSnapshotBody({
  breakdown,
  revision
}: {
  breakdown: BreakdownRevision
  revision?: SpecificationRevision
}): React.JSX.Element {
  const requirementName = (id: string): string =>
    revision?.content.requirements.find((item) => item.id === id)?.text ?? id
  return (
    <Stack gap="sm">
      {breakdown.content.tickets.map((ticket) => (
        <Stack
          key={ticket.id}
          gap={4}
          className="rounded border border-foreground-secondary/30 p-3"
        >
          <Text fw={600}>{ticket.title}</Text>
          <Text size="sm" className="whitespace-pre-wrap">
            {ticket.objective}
          </Text>
          <Text size="xs" className="!text-foreground-secondary">
            Exclusions: {ticket.exclusions || 'None'}
          </Text>
          <Text size="xs" className="!text-foreground-secondary">
            Requirements: {ticket.requirementIds.map(requirementName).join(', ')}
          </Text>
        </Stack>
      ))}
      {breakdown.content.deferrals.length > 0 && (
        <Stack gap={4}>
          <Text fw={600} size="sm">
            Deferrals
          </Text>
          {breakdown.content.deferrals.map((deferral) => (
            <Text key={deferral.requirementId} size="sm">
              {requirementName(deferral.requirementId)} ({deferral.kind}): {deferral.reason}
            </Text>
          ))}
        </Stack>
      )}
    </Stack>
  )
}

function TicketSnapshotBody({ input }: { input: ExecutionInput }): React.JSX.Element {
  const { ticket } = input
  return (
    <Stack gap="xs">
      <Text fw={600}>{ticket.title}</Text>
      <div>
        <Text size="xs" fw={600} className="!text-foreground-secondary">
          Objective
        </Text>
        <Text className="whitespace-pre-wrap">{ticket.objective}</Text>
      </div>
      <div>
        <Text size="xs" fw={600} className="!text-foreground-secondary">
          Scope exclusions
        </Text>
        <Text className="whitespace-pre-wrap">{ticket.exclusions || 'None'}</Text>
      </div>
      <div>
        <Text size="xs" fw={600} className="!text-foreground-secondary">
          Acceptance criteria
        </Text>
        {ticket.acceptanceCriteria.map((criterion, index) => (
          <Text key={index}>• {criterion}</Text>
        ))}
      </div>
    </Stack>
  )
}

function RecordSnapshotBody({
  text,
  acceptanceCriteria,
  sources,
  conversations,
  onSource
}: {
  text: string
  acceptanceCriteria?: IdeaCriterion[]
  sources: IdeaSource[]
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text fw={acceptanceCriteria ? 600 : undefined} className="whitespace-pre-wrap">
        {text}
      </Text>
      {acceptanceCriteria?.map((criterion) => (
        <Text key={criterion.id}>
          • {formatCriterionNumber(criterion.number)} {criterion.text}
        </Text>
      ))}
      {sources.length > 0 && (
        <SourceLinks sources={sources} conversations={conversations} onSource={onSource} />
      )}
    </Stack>
  )
}

function SnapshotBody({
  snapshot,
  conversations,
  onSource
}: {
  snapshot: AcceptedSnapshot
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element {
  switch (snapshot.kind) {
    case 'specification':
      return (
        <SpecificationDocument
          content={snapshot.content}
          questions={snapshot.questions}
          decisions={snapshot.decisions}
          conversations={conversations}
          onSource={onSource}
        />
      )
    case 'breakdown':
      return <BreakdownSnapshotBody breakdown={snapshot.breakdown} revision={snapshot.revision} />
    case 'ticket':
      return <TicketSnapshotBody input={snapshot.input} />
    case 'requirement':
      return (
        <RecordSnapshotBody
          text={snapshot.text}
          acceptanceCriteria={snapshot.acceptanceCriteria}
          sources={snapshot.sources}
          conversations={conversations}
          onSource={onSource}
        />
      )
    case 'decision':
      return (
        <RecordSnapshotBody
          text={snapshot.text}
          sources={snapshot.sources}
          conversations={conversations}
          onSource={onSource}
        />
      )
  }
}

export function SnapshotModalHost({
  conversations,
  onSource,
  children
}: {
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
  children: React.ReactNode
}): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<AcceptedSnapshot | null>(null)
  return (
    <OpenSnapshotContext.Provider value={setSnapshot}>
      {children}
      <Modal
        opened={snapshot !== null}
        onClose={() => setSnapshot(null)}
        title={snapshot?.title ?? ''}
        centered
        size="lg"
        classNames={{
          content: '!bg-background !text-foreground',
          header: '!bg-background !text-foreground',
          title: '!text-foreground',
          close: '!text-foreground-secondary'
        }}
      >
        {snapshot && (
          <Stack gap="sm">
            <Text size="xs" className="!text-foreground-secondary">
              Read-only snapshot · {snapshot.subtitle}
            </Text>
            <SnapshotBody
              snapshot={snapshot}
              conversations={conversations}
              onSource={(source) => {
                setSnapshot(null)
                onSource(source)
              }}
            />
          </Stack>
        )}
      </Modal>
    </OpenSnapshotContext.Provider>
  )
}

function specificationSnapshot(
  input: ExecutionInput,
  revision: SpecificationRevision | undefined,
  label: string
): AcceptedSnapshot {
  if (revision) {
    return {
      kind: 'specification',
      title: `Specification revision ${revision.number}`,
      subtitle: `${label} · ${revision.reviewedAt ? 'Reviewed' : 'Draft'}`,
      content: revision.content,
      questions: revision.questions,
      decisions: revision.decisions
    }
  }
  return {
    kind: 'specification',
    title: 'Accepted specification snapshot',
    subtitle: label,
    content: {
      problem: input.problem,
      intendedBehavior: input.intendedBehavior,
      constraints: input.constraints,
      nonGoals: input.nonGoals,
      requirements: input.requirements,
      decisionIds: input.decisions.map(({ id }) => id),
      sources: []
    },
    questions: [],
    decisions: input.decisions
  }
}

function LinkedArtifactChips({
  requirements,
  decisions,
  prefix,
  subtitle
}: {
  requirements: SpecificationRevision['content']['requirements']
  decisions: SpecificationRevision['decisions']
  prefix: 'Accepted' | 'Current'
  subtitle: string
}): React.JSX.Element {
  return (
    <>
      {requirements.map((requirement) => (
        <SnapshotChip
          key={requirement.id}
          label={`Requirement: ${shortLabel(requirement.text)}`}
          snapshot={{
            kind: 'requirement',
            title: `${prefix} requirement`,
            subtitle,
            text: requirement.text,
            acceptanceCriteria: requirement.acceptanceCriteria,
            sources: requirement.sources
          }}
        />
      ))}
      {decisions.map((decision) => (
        <SnapshotChip
          key={decision.id}
          label={`Decision: ${shortLabel(decision.text)}`}
          snapshot={{
            kind: 'decision',
            title: `${prefix} decision`,
            subtitle,
            text: decision.text,
            sources: decision.sources
          }}
        />
      ))}
    </>
  )
}

function SnapshotColumn({
  heading,
  specLabel,
  specSnapshot,
  breakdown,
  breakdownSubtitle,
  breakdownRevision,
  ticketInput,
  acceptedLabel,
  requirements,
  decisions,
  prefix,
  artifactSubtitle
}: {
  heading: string
  specLabel: string
  specSnapshot: AcceptedSnapshot
  breakdown?: BreakdownRevision
  breakdownSubtitle: string
  breakdownRevision?: SpecificationRevision
  ticketInput?: ExecutionInput
  acceptedLabel?: string
  requirements: SpecificationRevision['content']['requirements']
  decisions: SpecificationRevision['decisions']
  prefix: 'Accepted' | 'Current'
  artifactSubtitle: string
}): React.JSX.Element {
  return (
    <Stack gap={4} className="min-w-0">
      <Text size="xs" fw={600} className="!text-foreground-secondary">
        {heading}
      </Text>
      <Group gap="xs">
        <SnapshotChip label={specLabel} snapshot={specSnapshot} />
        {breakdown && (
          <SnapshotChip
            label={`Breakdown ${breakdown.number}`}
            snapshot={{
              kind: 'breakdown',
              title: `Breakdown ${breakdown.number}`,
              subtitle: breakdownSubtitle,
              breakdown,
              revision: breakdownRevision
            }}
          />
        )}
        {ticketInput && acceptedLabel && (
          <SnapshotChip
            label={`Ticket: ${shortLabel(ticketInput.ticket.title)}`}
            snapshot={{
              kind: 'ticket',
              title: `Ticket: ${ticketInput.ticket.title}`,
              subtitle: `Accepted ticket from ${acceptedLabel}`,
              input: ticketInput
            }}
          />
        )}
        <LinkedArtifactChips
          requirements={requirements}
          decisions={decisions}
          prefix={prefix}
          subtitle={artifactSubtitle}
        />
      </Group>
    </Stack>
  )
}

function VersionSnapshotsComparison({
  idea,
  input,
  revision,
  acceptedLabel
}: {
  idea: Idea
  input: ExecutionInput
  revision: SpecificationRevision
  acceptedLabel: string
}): React.JSX.Element {
  const acceptedRevision = idea.revisions.find(({ id }) => id === input.specificationRevisionId)
  const acceptedBreakdown = idea.breakdowns?.find(({ id }) => id === input.breakdownRevisionId)
  const currentBreakdown = idea.breakdowns?.findLast(
    (item) => item.specificationRevisionId === revision.id
  )
  const linkedRequirements = revision.content.requirements.filter((requirement) =>
    input.ticket.requirementIds.includes(requirement.id)
  )
  const linkedDecisions = revision.decisions.filter((decision) =>
    input.ticket.decisionIds.includes(decision.id)
  )
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 rounded border border-foreground-secondary/20 bg-background-secondary/60 p-2 @md:grid-cols-2">
      <SnapshotColumn
        heading={`Accepted versions (${acceptedLabel})`}
        specLabel={`Specification ${acceptedLabel}`}
        specSnapshot={specificationSnapshot(input, acceptedRevision, 'Accepted snapshot')}
        breakdown={acceptedBreakdown}
        breakdownSubtitle={`Accepted breakdown for ${acceptedLabel}`}
        breakdownRevision={acceptedRevision}
        ticketInput={input}
        acceptedLabel={acceptedLabel}
        requirements={input.requirements}
        decisions={input.decisions}
        prefix="Accepted"
        artifactSubtitle={`From ${acceptedLabel}`}
      />
      <SnapshotColumn
        heading={`Current reviewed revision (revision ${revision.number})`}
        specLabel={`Specification rev ${revision.number}`}
        specSnapshot={specificationSnapshot(input, revision, `Current revision ${revision.number}`)}
        breakdown={currentBreakdown}
        breakdownSubtitle={`Breakdown for revision ${revision.number}`}
        breakdownRevision={revision}
        requirements={linkedRequirements}
        decisions={linkedDecisions}
        prefix="Current"
        artifactSubtitle={`Revision ${revision.number} · Reviewed`}
      />
    </div>
  )
}

function DiffText({
  before,
  after,
  side
}: {
  before: string
  after: string
  side: 'before' | 'after'
}): React.JSX.Element {
  const parts = specificationDiff(before, after)[side]
  return (
    <Text size="sm" className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {parts.length
        ? parts.map((part, index) => (
            <span key={index} data-change={part.change} className={diffHighlight[part.change]}>
              {part.text}
            </span>
          ))
        : 'None'}
    </Text>
  )
}

function DifferenceSide({
  heading,
  side,
  difference,
  currentLabel,
  conversations,
  onSource
}: {
  heading: string
  side: 'before' | 'after'
  difference: SpecificationImpactDifference
  currentLabel: string
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element {
  const sources = side === 'before' ? difference.oldSources : difference.newSources
  const summary = side === 'before' ? difference.oldText : difference.newText
  return (
    <Stack gap={2} className="min-w-0">
      <Text size="xs" className="!text-foreground-secondary">
        {heading}
      </Text>
      {difference.field === 'evidence' ? (
        <>
          <Text size="sm">{summary}</Text>
          {sources && sources.length > 0 && (
            <SourceLinks sources={sources} conversations={conversations} onSource={onSource} />
          )}
        </>
      ) : side === 'after' && difference.field === 'reference' ? (
        <Text size="sm" className="!text-foreground-secondary">
          Removed in {currentLabel}
        </Text>
      ) : (
        <DiffText before={difference.oldText} after={difference.newText} side={side} />
      )}
    </Stack>
  )
}

function DifferenceRow({
  difference,
  acceptedLabel,
  currentLabel,
  conversations,
  onSource
}: {
  difference: SpecificationImpactDifference
  acceptedLabel: string
  currentLabel: string
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element {
  return (
    <Stack gap={4} className="rounded border border-foreground-secondary/30 bg-background p-2">
      <Group justify="space-between" gap="xs">
        <Text size="sm" fw={600}>
          {difference.label}
        </Text>
        <ImpactBadge classification={difference.kind} size="xs" />
      </Group>
      <div className="grid min-w-0 grid-cols-1 gap-2 @md:grid-cols-2">
        <DifferenceSide
          heading={`Before (${acceptedLabel})`}
          side="before"
          difference={difference}
          currentLabel={currentLabel}
          conversations={conversations}
          onSource={onSource}
        />
        <DifferenceSide
          heading={`After (${currentLabel})`}
          side="after"
          difference={difference}
          currentLabel={currentLabel}
          conversations={conversations}
          onSource={onSource}
        />
      </div>
    </Stack>
  )
}

function ImpactDifferencesList({
  input,
  impact,
  acceptedLabel,
  currentLabel,
  conversations,
  onSource
}: {
  input: ExecutionInput
  impact: SpecificationImpactResult
  acceptedLabel: string
  currentLabel: string
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element | null {
  const triggers = specificationImpactTriggerLabels(impact)
  if (!impact.differences.length) return null
  return (
    <Stack gap="xs">
      {triggers.length > 0 && (
        <Text size="xs" className="!text-foreground-secondary">
          {impact.classification === 'wording_or_evidence_only'
            ? `Changed: ${triggers.join(', ')}`
            : `Triggered by: ${triggers.join(', ')}`}
        </Text>
      )}
      <Title order={4} size="xs" className="!text-foreground-secondary">
        Before and after (
        {input.ticket.exclusions
          ? `Ticket exclusions: ${input.ticket.exclusions}`
          : 'No ticket exclusions'}
        )
      </Title>
      {impact.differences.map((difference, index) => (
        <DifferenceRow
          key={`${difference.record}:${difference.recordId ?? ''}:${difference.field}:${index}`}
          difference={difference}
          acceptedLabel={acceptedLabel}
          currentLabel={currentLabel}
          conversations={conversations}
          onSource={onSource}
        />
      ))}
    </Stack>
  )
}

function ReplacementSelect({
  removed,
  revision,
  selection,
  disabled,
  onSelect
}: {
  removed: SpecificationImpactDifference
  revision: SpecificationRevision
  selection: ReferenceReplacementSelection
  disabled: boolean
  onSelect: (bucket: 'requirements' | 'decisions', recordId: string, next: string) => void
}): React.JSX.Element | null {
  if (!removed.recordId) return null
  const recordId = removed.recordId
  const bucket = replacementKey(removed.record)
  const options =
    bucket === 'requirements'
      ? revision.content.requirements.map((item) => ({ value: item.id, label: item.text }))
      : revision.decisions.map((item) => ({ value: item.id, label: item.text }))
  return (
    <Select
      classNames={inputClasses}
      label={`Replacement for removed ${removed.record}: ${removed.oldText}`}
      placeholder={
        options.length
          ? `Choose replacement ${removed.record}`
          : `No ${removed.record}s available in revision ${revision.number}`
      }
      data={options}
      value={selection[bucket][recordId] ?? null}
      disabled={disabled || options.length === 0}
      comboboxProps={{ withinPortal: false }}
      onChange={(next) => {
        if (next) onSelect(bucket, recordId, next)
      }}
    />
  )
}

function RemovedReferenceResolution({
  workItemName,
  removedReferences,
  revision,
  started,
  disabled,
  onReviewBreakdown,
  onAdoptWithReplacement
}: {
  workItemName: string
  removedReferences: SpecificationImpactDifference[]
  revision: SpecificationRevision
  started: boolean
  disabled: boolean
  onReviewBreakdown: () => void
  onAdoptWithReplacement: (replacements: ReferenceReplacementSelection) => void
}): React.JSX.Element {
  const [selection, setSelection] = useState<ReferenceReplacementSelection>({
    requirements: {},
    decisions: {}
  })
  const allChosen = removedReferences.every(
    (removed) =>
      Boolean(removed.recordId) &&
      Boolean(selection[replacementKey(removed.record)][removed.recordId!])
  )
  const update = (bucket: 'requirements' | 'decisions', recordId: string, next: string): void =>
    setSelection((prev) => ({ ...prev, [bucket]: { ...prev[bucket], [recordId]: next } }))
  return (
    <Stack gap="xs" role="alert" className="rounded border border-danger/60 bg-danger/10 p-3">
      <Text size="sm" fw={600}>
        {workItemName} references removed scope
      </Text>
      <Text size="sm">
        Removed in revision {revision.number}:{' '}
        {removedReferences.map((item) => `“${item.oldText}”`).join(', ')}. This Work Item, its Runs,
        and any external task stay unchanged until you review a new breakdown or choose a
        replacement.
      </Text>
      {removedReferences.map((removed) => (
        <ReplacementSelect
          key={removed.recordId ?? removed.oldText}
          removed={removed}
          revision={revision}
          selection={selection}
          disabled={disabled}
          onSelect={update}
        />
      ))}
      <Group gap="xs">
        <Button className={buttonClass} onClick={onReviewBreakdown}>
          Review new breakdown
        </Button>
        <Button
          className={secondaryClass}
          disabled={disabled || !allChosen}
          onClick={() => onAdoptWithReplacement(selection)}
        >
          {started ? 'Create follow-up with chosen replacement' : 'Adopt with chosen replacement'}
        </Button>
      </Group>
    </Stack>
  )
}

interface WorkItemImpactDetailsProps {
  idea: Idea
  workItemName: string
  input: ExecutionInput
  revision: SpecificationRevision
  impact: SpecificationImpactResult
  started: boolean
  disabled: boolean
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
  onReviewBreakdown: () => void
  onAdoptWithReplacement: (replacements: ReferenceReplacementSelection) => void
}

export function WorkItemImpactDetails(props: WorkItemImpactDetailsProps): React.JSX.Element {
  const acceptedRevision = props.idea.revisions.find(
    ({ id }) => id === props.input.specificationRevisionId
  )
  const acceptedLabel = `rev ${acceptedRevision?.number ?? props.input.specificationRevisionId}`
  const currentLabel = `rev ${props.revision.number}`
  return (
    <Stack gap="xs" className="min-w-0 @container">
      <VersionSnapshotsComparison
        idea={props.idea}
        input={props.input}
        revision={props.revision}
        acceptedLabel={acceptedLabel}
      />
      <ImpactDifferencesList
        input={props.input}
        impact={props.impact}
        acceptedLabel={acceptedLabel}
        currentLabel={currentLabel}
        conversations={props.conversations}
        onSource={props.onSource}
      />
      {props.impact.classification === 'reference_removed' && (
        <RemovedReferenceResolution
          workItemName={props.workItemName}
          removedReferences={props.impact.removedReferences}
          revision={props.revision}
          started={props.started}
          disabled={props.disabled}
          onReviewBreakdown={props.onReviewBreakdown}
          onAdoptWithReplacement={props.onAdoptWithReplacement}
        />
      )}
    </Stack>
  )
}
