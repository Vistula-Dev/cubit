import { Stack, Text } from '@mantine/core'
import type { Conversation } from '../../../shared/conversations'
import type { Idea, IdeaSource, SpecificationContent } from '../../../shared/ideas'
import { AssistantMarkdown } from './AssistantMarkdown'
import { SourceLinks } from './IdeaSources'
import { sourceKey } from '../utils/ideaForms'

interface SpecificationDocumentProps {
  content?: SpecificationContent
  questions: Idea['questions']
  decisions: Array<Pick<Idea['findings'][number], 'id' | 'text' | 'sources'>>
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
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
    ...content.requirements.flatMap((requirement, index) => [
      `### ${index + 1}. ${requirement.text}`,
      ...requirement.acceptanceCriteria.map((criterion) => `- ${criterion}`)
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

export default function SpecificationDocument(
  props: SpecificationDocumentProps
): React.JSX.Element {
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
        ...props.content.requirements.flatMap((requirement) => requirement.sources),
        ...props.decisions.flatMap((decision) => decision.sources)
      ].map((source) => [sourceKey(source), source])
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
        <details>
          <summary className="cursor-pointer text-sm text-foreground-secondary">
            Source messages ({sources.length})
          </summary>
          <SourceLinks
            sources={sources}
            conversations={props.conversations}
            onSource={props.onSource}
          />
        </details>
      )}
    </Stack>
  )
}
