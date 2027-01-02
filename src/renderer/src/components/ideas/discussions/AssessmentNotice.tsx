import { Group, Text } from '@mantine/core'
import type { Conversation } from '../../../../../shared/conversations'
import { discussionContextOf } from '../../../../../shared/ideas/discussionContext'
import { includedDiscussions } from '../../../../../shared/ideas/specificationSources'
import type { IdeaWorkspaceProps } from '../ideaViewProps'
import { ReviewSources } from '../ReviewSources'

/** Tells that a finished Independent assessment feeds the Specification like other discussions. */
export function AssessmentNotice({
  conversation,
  ...props
}: Pick<IdeaWorkspaceProps, 'idea' | 'state' | 'conversations'> & {
  conversation: Conversation
}): React.JSX.Element | null {
  if (
    props.idea.archived ||
    discussionContextOf(conversation).mode !== 'independent' ||
    conversation.turns.at(-1)?.status !== 'completed'
  )
    return null
  const included = includedDiscussions(props.idea, [conversation]).length > 0
  return (
    <Group gap="md" justify="space-between" align="start" wrap="nowrap">
      <Text size="sm" role="status">
        {included
          ? 'Assessment finished. It will contribute to the Specification unless you exclude it.'
          : 'Assessment finished. It is excluded from the Specification.'}
      </Text>
      <ReviewSources {...props} />
    </Group>
  )
}
