import { Stack, Text } from '@mantine/core'
import type { Conversation } from '../../../../shared/conversations'
import type { IdeaCriterion, IdeaRequirement } from '../../../../shared/ideas/ideaEvidence'
import type { Idea, IdeaSource, SpecificationContent } from '../../../../shared/ideas/ideas'
import {
  formatCriterionNumber,
  formatRequirementLabel
} from '../../../../shared/ideas/specificationIds'
import { AssistantMarkdown } from '../AssistantMarkdown'
import { SourceLinks } from './IdeaSources'
import { ideaSourceKey } from '../../../../shared/ideas/ideaEvidence'

interface SpecificationDocumentProps {
  content?: SpecificationContent
  questions: Idea['questions']
  decisions: Array<Pick<Idea['findings'][number], 'id' | 'text' | 'sources'>>
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}

function criterionMarkdown(criterion: IdeaCriterion): string {
  const lines = criterion.text.split(/\r\n|\r|\n/)
  const [first, ...rest] = lines
  const code = `**${formatCriterionNumber(criterion.number)}**`
  if (!rest.length) return `- ${code} ${first}`
  return [
    `- ${code} ${first}  `,
    ...rest.map((line, index) => `  ${line}${index < rest.length - 1 ? '  ' : ''}`)
  ].join('\n')
}

function requirementLinksMarkdown(
  requirement: IdeaRequirement,
  decisions: SpecificationDocumentProps['decisions'],
  questions: Idea['questions']
): string[] {
  const linkedDecisions = requirement.decisionIds
    .map((id) => decisions.find((decision) => decision.id === id)?.text)
    .filter((text): text is string => Boolean(text))
  const linkedQuestions = requirement.questionIds
    .map((id) => questions.find((question) => question.id === id)?.text)
    .filter((text): text is string => Boolean(text))
  return [
    ...(linkedDecisions.length ? [`Linked decisions: ${linkedDecisions.join('; ')}`] : []),
    ...(linkedQuestions.length ? [`Linked questions: ${linkedQuestions.join('; ')}`] : [])
  ]
}

function specificationMarkdown(
  content: SpecificationContent,
  questions: Idea['questions'],
  decisions: SpecificationDocumentProps['decisions']
): string {
  return [
    '## Problem',
    content.problem,
    '## Intended behavior',
    content.intendedBehavior,
    '## Requirements',
    ...content.requirements.flatMap((requirement) => [
      `### ${formatRequirementLabel(requirement)}`,
      requirement.acceptanceCriteria.map(criterionMarkdown).join('\n'),
      ...requirementLinksMarkdown(requirement, decisions, questions)
    ]),
    ...(content.constraints ? ['## Constraints', content.constraints] : []),
    ...(content.nonGoals ? ['## Non-goals', content.nonGoals] : []),
    ...(decisions.length
      ? ['## Agreed decisions', ...decisions.map((decision) => `- ${decision.text}`)]
      : []),
    ...(questions.length
      ? [
          '## Questions',
          ...questions.map(
            (question) =>
              `- ${question.text}: ${question.answer ?? (question.blocking ? 'Unresolved — blocks review' : 'Unresolved')}`
          )
        ]
      : [])
  ].join('\n\n')
}

export function SpecificationDocument(props: SpecificationDocumentProps): React.JSX.Element {
  if (!props.content)
    return (
      <Text className="!text-foreground-secondary">
        Discuss the outcome in chat, then draft a specification. You can edit the generated document
        if needed.
      </Text>
    )
  const sources = [
    ...new Map(
      [
        ...props.content.sources,
        ...props.content.requirements.flatMap((requirement) => [
          ...requirement.sources,
          ...requirement.acceptanceCriteria.flatMap((criterion) => criterion.sources)
        ]),
        ...props.decisions.flatMap((decision) => decision.sources)
      ].map((source) => [ideaSourceKey(source), source])
    ).values()
  ]
  return (
    <Stack component="article" gap="md" aria-label="Specification document">
      <div className="implementation-plan">
        <AssistantMarkdown
          content={specificationMarkdown(props.content, props.questions, props.decisions)}
        />
      </div>
      {sources.length > 0 && (
        <section aria-label="Source messages">
          <Text size="sm" className="!text-foreground-secondary">
            Source messages
          </Text>
          <SourceLinks
            sources={sources}
            conversations={props.conversations}
            onSource={props.onSource}
          />
        </section>
      )}
    </Stack>
  )
}
