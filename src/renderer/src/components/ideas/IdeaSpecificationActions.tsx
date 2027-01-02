import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, FileTextIcon } from '@phosphor-icons/react'
import type { IdeaWorkspaceProps } from './ideaViewProps'
import { exceedsIdeaDiscussionLimit } from '../../../../shared/ideas/ideaDiscussionSize'
import { includedDiscussions } from '../../../../shared/ideas/specificationSources'
import { ConversationActionGroup } from '../conversations/stages/ConversationActionGroup'
import { buttonClass } from '../controlClasses'

export function IdeaSpecificationActions({
  idea,
  conversations,
  onOpen
}: Pick<IdeaWorkspaceProps, 'idea' | 'conversations'> & {
  onOpen: () => void
}): React.JSX.Element | null {
  const revision = idea.revisions.at(-1)
  const completed = conversations.some((conversation) =>
    conversation.turns.some((turn) => turn.status === 'completed')
  )
  if (!revision && (!completed || idea.archived)) return null
  return (
    <Stack align="center" gap={4} className="py-2">
      <Text size="xs" className="!text-foreground-secondary">
        {revision
          ? `Specification · revision ${revision.number} · ${revision.reviewedAt ? 'Reviewed' : 'Draft'}`
          : 'Turn this discussion into a specification to review'}
      </Text>
      <ConversationActionGroup label="Idea specification actions">
        <Button
          radius="xl"
          className={
            revision
              ? '!bg-background-secondary !text-foreground hover:!bg-foreground/10'
              : buttonClass
          }
          leftSection={<FileTextIcon aria-hidden size={16} />}
          disabled={
            !revision && exceedsIdeaDiscussionLimit(includedDiscussions(idea, conversations))
          }
          onClick={onOpen}
        >
          {revision ? 'Open specification' : 'Draft specification'}
        </Button>
        {revision && !revision.reviewedAt && !idea.archived && (
          <Button
            radius="xl"
            className={buttonClass}
            rightSection={<ArrowRightIcon aria-hidden size={16} />}
            onClick={onOpen}
          >
            Review specification
          </Button>
        )}
      </ConversationActionGroup>
    </Stack>
  )
}
