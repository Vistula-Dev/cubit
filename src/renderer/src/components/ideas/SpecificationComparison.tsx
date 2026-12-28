import { Group, Select, Stack, Text, Title } from '@mantine/core'
import { useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { Idea, IdeaSource, SpecificationRevision } from '../../../../shared/ideas/ideas'
import { ChangedText, ComparisonLegend, type ComparisonSide } from './ChangedText'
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

function ComparedRequirements({
  revision,
  other,
  side,
  conversations,
  onSource
}: RevisionProps): React.JSX.Element {
  return (
    <>
      <Text fw={600}>Requirements</Text>
      {revision.content.requirements.map((requirement) => {
        const previous = other.content.requirements.find(({ id }) => id === requirement.id)
        return (
          <Stack key={requirement.id} gap={2}>
            <ComparedText text={requirement.text} other={previous?.text ?? ''} side={side} bold />
            <ComparedText
              text={requirement.acceptanceCriteria.map((item) => `• ${item}`).join('\n')}
              other={previous?.acceptanceCriteria.map((item) => `• ${item}`).join('\n') ?? ''}
              side={side}
            />
            <SourceLinks
              sources={requirement.sources}
              conversations={conversations}
              onSource={onSource}
            />
          </Stack>
        )
      })}
    </>
  )
}

function ComparedContext({
  revision,
  other,
  side,
  conversations,
  onSource
}: RevisionProps): React.JSX.Element {
  return (
    <>
      <Text fw={600}>Decisions</Text>
      {revision.decisions.map((decision) => (
        <Stack key={decision.id} gap={2}>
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
        </Stack>
      ))}
      <Text fw={600}>Questions at this revision</Text>
      {revision.questions.map((question) => {
        const matching = other.questions.find(({ id }) => id === question.id)
        const describe = (item: typeof question): string =>
          `${item.text} · ${item.answer ?? (item.blocking ? 'Unresolved — blocking' : 'Unresolved')}`
        return (
          <ComparedText
            key={question.id}
            text={describe(question)}
            other={matching ? describe(matching) : ''}
            side={side}
          />
        )
      })}
    </>
  )
}

function RevisionContent(props: RevisionProps): React.JSX.Element {
  const { revision, other, side, conversations, onSource } = props
  const fields = [
    ['Problem', revision.content.problem, other.content.problem],
    ['Intended behavior', revision.content.intendedBehavior, other.content.intendedBehavior]
  ]
  const remaining = [
    ['Constraints', revision.content.constraints, other.content.constraints],
    ['Non-goals', revision.content.nonGoals, other.content.nonGoals]
  ]
  return (
    <Stack gap="xs" className="min-w-0">
      <Title order={4}>
        Revision {revision.number} · {revision.reviewedAt ? 'Reviewed' : 'Draft'}
      </Title>
      {fields.map(([label, text, previous]) => (
        <div key={label}>
          <Text fw={600}>{label}</Text>
          <ComparedText text={text} other={previous} side={side} />
        </div>
      ))}
      <ComparedRequirements {...props} />
      {remaining.map(([label, text, previous]) => (
        <div key={label}>
          <Text fw={600}>{label}</Text>
          <ComparedText text={text} other={previous} side={side} />
        </div>
      ))}
      <ComparedContext {...props} />
      <SourceLinks
        sources={revision.content.sources}
        conversations={conversations}
        onSource={onSource}
      />
    </Stack>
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
      <ComparisonLegend />
      <div className="grid min-w-0 grid-cols-1 gap-4 @md:grid-cols-2">
        <RevisionContent
          revision={before}
          other={after}
          side="before"
          conversations={conversations}
          onSource={onSource}
        />
        <RevisionContent
          revision={after}
          other={before}
          side="after"
          conversations={conversations}
          onSource={onSource}
        />
      </div>
    </Stack>
  )
}
