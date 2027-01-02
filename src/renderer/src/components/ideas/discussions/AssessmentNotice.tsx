import { Text } from '@mantine/core'
import type { Conversation } from '../../../../../shared/conversations'
import { discussionContextOf } from '../../../../../shared/ideas/discussionContext'
import { includedDiscussions } from '../../../../../shared/ideas/specificationSources'
import type { IdeaWorkspaceProps } from '../ideaViewProps'

/** Tells that a finished Independent assessment feeds the Specification like other discussions. */
export function AssessmentNotice({
  conversation,
  idea
}: Pick<IdeaWorkspaceProps, 'idea'> & {
  conversation: Conversation
}): React.JSX.Element | null {
  if (
    idea.archived ||
    discussionContextOf(conversation).mode !== 'independent' ||
    conversation.turns.at(-1)?.status !== 'completed' ||
    // A discussion that only now became an assessment has no session in that context yet.
    conversation.provider.threadId === null
  )
    return null
  const included = includedDiscussions(idea, [conversation]).length > 0
  return (
    <Text size="sm" role="status">
      {included
        ? 'Assessment finished. It will contribute to the Specification unless you exclude it under Review sources.'
        : 'Assessment finished. It is excluded from the Specification.'}
    </Text>
  )
}
