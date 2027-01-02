import { Badge, Button, Spoiler, Stack, Text, UnstyledButton } from '@mantine/core'
import { ArrowRightIcon, ChatCircleTextIcon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import { ideaSourceKey, type IdeaRequirement } from '../../../../shared/ideas/ideaEvidence'
import type { Idea, IdeaSource, SpecificationRevision } from '../../../../shared/ideas/ideas'
import { formatCriterionNumber } from '../../../../shared/ideas/specificationIds'
import type { WorkItem } from '../../models/WorkItem'
import { SourceQuote } from './IdeaSources'
import { quotedMessagesForSources } from './answerEditorModel'
import {
  linkedRecords,
  requirementEvidence,
  requirementWork,
  type RequirementEvidence
} from './requirementLinks'

/** Everything a requirement can link to, and how to open it. */
export interface RequirementContext {
  idea: Idea
  workItems: WorkItem[]
  conversations: Conversation[]
  questions: Idea['questions']
  decisions: SpecificationRevision['decisions']
  /** Names the requirement whose evidence is opened, so that the discussion can lead back to it. */
  onSource: (source: IdeaSource, requirement?: IdeaRequirement) => void
  onQuestion: (id: string) => void
  onOpenWorkItem: (id: string) => void
}

export interface RequirementDetailsProps {
  requirement: IdeaRequirement
  context: RequirementContext
}

function DetailsGroup({
  title,
  children
}: {
  title: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <Stack component="section" aria-label={title} gap={6}>
      <Text size="xs" fw={600} className="!text-foreground-secondary">
        {title}
      </Text>
      {children}
    </Stack>
  )
}

function LinkedRecord({
  children,
  onOpen
}: {
  children: ReactNode
  onOpen: () => void
}): React.JSX.Element {
  return (
    <UnstyledButton
      className="flex w-full items-start justify-between gap-2 rounded text-left !text-sm hover:underline focus-visible:ring-1 focus-visible:ring-foreground"
      onClick={onOpen}
    >
      <span className="min-w-0 break-words">{children}</span>
      <ArrowRightIcon aria-hidden className="mt-0.5 shrink-0 text-foreground-secondary" size={14} />
    </UnstyledButton>
  )
}

/** The message that supports a requirement. Sources do not record a passage within it yet. */
function EvidencePassage({
  evidence,
  conversations,
  onOpen
}: {
  evidence: RequirementEvidence
  conversations: Conversation[]
  onOpen: () => void
}): React.JSX.Element {
  const [quote] = quotedMessagesForSources([evidence.source], conversations)
  const criteria = evidence.criteria.map(formatCriterionNumber).join(', ')
  return (
    <Stack gap={4}>
      <Text size="xs" className="!text-foreground-secondary">
        {[quote?.speaker, quote?.conversationTitle, criteria].filter(Boolean).join(' · ')}
      </Text>
      {quote ? (
        <Spoiler maxHeight={120} showLabel="Show more" hideLabel="Show less">
          <SourceQuote className="text-sm">{quote.content}</SourceQuote>
        </Spoiler>
      ) : (
        <Text size="sm">
          {conversations.some(({ id }) => id === evidence.source.conversationId)
            ? 'This message no longer exists.'
            : 'The discussion is not loaded.'}
        </Text>
      )}
      <Button
        size="compact-xs"
        variant="subtle"
        className="self-start !text-foreground hover:!bg-foreground-secondary/20"
        leftSection={<ChatCircleTextIcon aria-hidden size={14} />}
        aria-description={quote?.content.slice(0, 100)}
        onClick={onOpen}
      >
        Open message
      </Button>
    </Stack>
  )
}

function EvidenceGroup({ requirement, context }: RequirementDetailsProps): React.JSX.Element {
  const evidence = requirementEvidence(requirement)
  return (
    <DetailsGroup title="Evidence">
      {!evidence.length && <Text size="sm">Evidence is missing.</Text>}
      {evidence.map((entry) => (
        <EvidencePassage
          key={ideaSourceKey(entry.source)}
          evidence={entry}
          conversations={context.conversations}
          onOpen={() => context.onSource(entry.source, requirement)}
        />
      ))}
    </DetailsGroup>
  )
}

function QuestionsGroup({
  requirement,
  context
}: RequirementDetailsProps): React.JSX.Element | null {
  const questions = linkedRecords(context.questions, requirement.questionIds)
  if (!questions.length) return null
  return (
    <DetailsGroup title="Questions">
      {questions.map(({ id, text, answer }) => (
        <Stack key={id} gap={4}>
          <LinkedRecord onOpen={() => context.onQuestion(id)}>{text}</LinkedRecord>
          {answer ? (
            <Text size="sm" className="!text-foreground-secondary">
              {answer}
            </Text>
          ) : (
            <Badge size="sm" className="!bg-foreground-secondary/20 !text-foreground !normal-case">
              Open
            </Badge>
          )}
        </Stack>
      ))}
    </DetailsGroup>
  )
}

function WorkGroup({ requirement, context }: RequirementDetailsProps): React.JSX.Element | null {
  const { tickets, workItems } = requirementWork(requirement.id, context.idea, context.workItems)
  return (
    <>
      {workItems.length > 0 && (
        <DetailsGroup title="Work Items">
          {workItems.map((item) => (
            <LinkedRecord key={item.id} onOpen={() => context.onOpenWorkItem(item.id)}>
              {item.name}
            </LinkedRecord>
          ))}
        </DetailsGroup>
      )}
      {tickets.length > 0 && (
        <DetailsGroup title="Tickets without a Work Item">
          {tickets.map((ticket) => (
            <Text key={ticket.id} size="sm">
              {ticket.title}
            </Text>
          ))}
        </DetailsGroup>
      )}
    </>
  )
}

/** What supports a requirement and what follows from it. */
export function RequirementDetails(props: RequirementDetailsProps): React.JSX.Element {
  const decisions = linkedRecords(props.context.decisions, props.requirement.decisionIds)
  return (
    <Stack gap="md">
      <EvidenceGroup {...props} />
      {decisions.length > 0 && (
        <DetailsGroup title="Decisions">
          {decisions.map(({ id, text }) => (
            <Text key={id} size="sm">
              {text}
            </Text>
          ))}
        </DetailsGroup>
      )}
      <QuestionsGroup {...props} />
      <WorkGroup {...props} />
    </Stack>
  )
}
