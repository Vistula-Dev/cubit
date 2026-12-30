import { Group, Select, Stack, Text, Title } from '@mantine/core'
import { useRef, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { IdeaCriterion } from '../../../../shared/ideas/ideaEvidence'
import type { Idea, IdeaSource, SpecificationRevision } from '../../../../shared/ideas/ideas'
import { ChangedText, ComparisonLegend, type ComparisonSide } from './ChangedText'
import {
  formatCriterionNumber,
  formatRequirementNumber
} from '../../../../shared/ideas/specificationIds'
import {
  specificationChangeList,
  type SpecificationRecordChange,
  type SpecificationSection
} from '../../../../shared/ideas/specificationChangeList'
import { reveal } from '../navigation/usePlaceTarget'
import { ChangeCounts } from './comparison/ChangeCounts'
import { findChangedRecord } from './comparison/changedRecord'
import { ComparedRecord } from './comparison/ComparedRecord'
import { SourceLinks } from './IdeaSources'
import { inputClasses } from '../controlClasses'

interface ComparisonProps {
  idea: Idea
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}

interface RevisionProps extends Pick<ComparisonProps, 'conversations' | 'onSource'> {
  revision: SpecificationRevision
  other: SpecificationRevision
  side: ComparisonSide
  changes: SpecificationRecordChange[]
}

function ComparedText({
  text,
  other,
  side,
  bold
}: {
  text: string
  other: string
  side: ComparisonSide
  bold?: boolean
}): React.JSX.Element {
  return (
    <ChangedText
      before={side === 'before' ? text : other}
      after={side === 'after' ? text : other}
      side={side}
      bold={bold}
    />
  )
}

function ComparedCriterion({
  criterion,
  otherText,
  side,
  changes,
  conversations,
  onSource
}: Omit<RevisionProps, 'revision' | 'other'> & {
  criterion: IdeaCriterion
  otherText: string
}): React.JSX.Element {
  return (
    <ComparedRecord recordId={criterion.id} side={side} changes={changes} pl="sm">
      <Group gap="xs" align="baseline" wrap="nowrap">
        <Text size="xs" fw={600} className="shrink-0 !text-foreground-secondary">
          {formatCriterionNumber(criterion.number)}
        </Text>
        <ComparedText text={criterion.text} other={otherText} side={side} />
      </Group>
      {criterion.sources.length > 0 && (
        <SourceLinks
          sources={criterion.sources}
          conversations={conversations}
          onSource={onSource}
        />
      )}
    </ComparedRecord>
  )
}

function ComparedRequirements({
  revision,
  other,
  side,
  changes,
  conversations,
  onSource
}: RevisionProps): React.JSX.Element {
  // A criterion can belong to another requirement in the other revision.
  const otherCriteria = new Map(
    other.content.requirements.flatMap(({ acceptanceCriteria }) =>
      acceptanceCriteria.map((criterion) => [criterion.id, criterion.text] as const)
    )
  )
  return (
    <>
      <Text fw={600}>Requirements</Text>
      {revision.content.requirements.map((requirement) => {
        const previous = other.content.requirements.find(({ id }) => id === requirement.id)
        return (
          <ComparedRecord
            key={requirement.id}
            recordId={requirement.id}
            side={side}
            changes={changes}
            gap={4}
          >
            <Group gap="xs" align="baseline" wrap="nowrap">
              <Text size="xs" fw={600} className="shrink-0 !text-foreground-secondary">
                {formatRequirementNumber(requirement.number)}
              </Text>
              <ComparedText text={requirement.text} other={previous?.text ?? ''} side={side} bold />
            </Group>
            {requirement.acceptanceCriteria.map((criterion) => (
              <ComparedCriterion
                key={criterion.id}
                criterion={criterion}
                otherText={otherCriteria.get(criterion.id) ?? ''}
                side={side}
                changes={changes}
                conversations={conversations}
                onSource={onSource}
              />
            ))}
            <SourceLinks
              sources={requirement.sources}
              conversations={conversations}
              onSource={onSource}
            />
          </ComparedRecord>
        )
      })}
    </>
  )
}

function ComparedContext({
  revision,
  other,
  side,
  changes,
  conversations,
  onSource
}: RevisionProps): React.JSX.Element {
  return (
    <>
      <Text fw={600}>Decisions</Text>
      {revision.decisions.map((decision) => (
        <ComparedRecord key={decision.id} recordId={decision.id} side={side} changes={changes}>
          <ComparedText
            text={decision.text}
            other={other.decisions.find(({ id }) => id === decision.id)?.text ?? ''}
            side={side}
          />
          <SourceLinks
            sources={decision.sources}
            conversations={conversations}
            onSource={onSource}
          />
        </ComparedRecord>
      ))}
      <Text fw={600}>Questions at this revision</Text>
      {revision.questions.map((question) => {
        const matching = other.questions.find(({ id }) => id === question.id)
        const describe = (item: typeof question): string =>
          `${item.text} · ${item.answer ?? (item.blocking ? 'Unresolved — blocking' : 'Unresolved')}`
        return (
          <ComparedRecord key={question.id} recordId={question.id} side={side} changes={changes}>
            <ComparedText
              text={describe(question)}
              other={matching ? describe(matching) : ''}
              side={side}
            />
            {question.answerSources && question.answerSources.length > 0 && (
              <SourceLinks
                sources={question.answerSources}
                conversations={conversations}
                onSource={onSource}
              />
            )}
          </ComparedRecord>
        )
      })}
    </>
  )
}

function ComparedSection({
  id,
  label,
  revision,
  other,
  side,
  changes
}: RevisionProps & {
  id: Exclude<SpecificationSection, 'sources'>
  label: string
}): React.JSX.Element {
  return (
    <ComparedRecord recordId={id} side={side} changes={changes} gap={0}>
      <Text fw={600}>{label}</Text>
      <ComparedText text={revision.content[id]} other={other.content[id]} side={side} />
    </ComparedRecord>
  )
}

function RevisionContent(props: RevisionProps): React.JSX.Element {
  const { revision, side, changes, conversations, onSource } = props
  return (
    <Stack gap="xs" className="min-w-0">
      <Title order={4}>
        Revision {revision.number} · {revision.reviewedAt ? 'Reviewed' : 'Draft'}
      </Title>
      <ComparedSection {...props} id="problem" label="Problem" />
      <ComparedSection {...props} id="intendedBehavior" label="Intended behavior" />
      <ComparedRequirements {...props} />
      <ComparedSection {...props} id="constraints" label="Constraints" />
      <ComparedSection {...props} id="nonGoals" label="Non-goals" />
      <ComparedContext {...props} />
      <ComparedRecord recordId="sources" side={side} changes={changes}>
        <SourceLinks
          sources={revision.content.sources}
          conversations={conversations}
          onSource={onSource}
        />
      </ComparedRecord>
    </Stack>
  )
}

function ComparedRevisions({
  before,
  after,
  ...links
}: Pick<ComparisonProps, 'conversations' | 'onSource'> & {
  before: SpecificationRevision
  after: SpecificationRevision
}): React.JSX.Element {
  const columns = useRef<HTMLDivElement>(null)
  const changes = specificationChangeList(before, after)
  return (
    <>
      <ChangeCounts
        changes={changes}
        onOpen={(change) => {
          const record = columns.current && findChangedRecord(columns.current, change)
          if (record) reveal(record)
        }}
      />
      <ComparisonLegend />
      <div ref={columns} className="grid min-w-0 grid-cols-1 gap-4 @md:grid-cols-2">
        <RevisionContent
          revision={before}
          other={after}
          side="before"
          changes={changes}
          {...links}
        />
        <RevisionContent
          revision={after}
          other={before}
          side="after"
          changes={changes}
          {...links}
        />
      </div>
    </>
  )
}

export function SpecificationComparison({
  idea,
  conversations,
  onSource
}: ComparisonProps): React.JSX.Element | null {
  const [beforeId, setBeforeId] = useState<string | null>(null)
  const [afterId, setAfterId] = useState<string | null>(null)
  if (!idea.revisions.length) return null
  const before =
    idea.revisions.find((revision) => revision.id === beforeId) ??
    idea.revisions.at(-2) ??
    idea.revisions[0]
  const after = idea.revisions.find((revision) => revision.id === afterId) ?? idea.revisions.at(-1)!
  const data = idea.revisions.map((revision) => ({
    value: revision.id,
    label: `Revision ${revision.number}${revision.reviewedAt ? ' · Reviewed' : ' · Draft'}`
  }))
  return (
    <Stack className="min-w-0 @container">
      <Title order={3}>Compare revisions</Title>
      <Group grow>
        <Select
          classNames={inputClasses}
          label="Earlier revision"
          data={data}
          value={before.id}
          onChange={setBeforeId}
        />
        <Select
          classNames={inputClasses}
          label="Later revision"
          data={data}
          value={after.id}
          onChange={setAfterId}
        />
      </Group>
      <ComparedRevisions
        before={before}
        after={after}
        conversations={conversations}
        onSource={onSource}
      />
    </Stack>
  )
}
