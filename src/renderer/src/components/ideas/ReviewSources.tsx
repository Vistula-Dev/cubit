import { Button, Checkbox, Group, Stack, Text } from '@mantine/core'
import { ListChecksIcon, WarningIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import {
  discussionContextNames,
  discussionContextOf
} from '../../../../shared/ideas/discussionContext'
import type {
  SpecificationSource,
  SpecificationSources
} from '../../../../shared/ideas/specificationSources'
import { providerNames } from '../../../../shared/providers'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { plural } from '../../utils/plural'
import { DialogFrame } from '../ConfirmationModal'
import { describeSources } from './describeSources'
import { discussionName } from './discussions/discussionName'
import type { IdeaWorkspaceProps } from './ideaViewProps'
import { useSpecificationSources } from './useSpecificationSources'

type ReviewSourcesProps = Pick<IdeaWorkspaceProps, 'idea' | 'state' | 'conversations'>

function describeDiscussion(source: SpecificationSource, conversation?: Conversation): string {
  const target = conversation?.target
  const latest = conversation?.turns.at(-1)
  return [
    target ? `${providerNames[target.providerId]} · ${target.modelId}` : 'Default model',
    conversation && discussionContextNames[discussionContextOf(conversation).mode],
    plural(source.messages, 'message'),
    latest && `last activity ${formatMessageTimestamp(latest.updatedAt)}`,
    conversation?.archivedAt && 'archived'
  ]
    .filter(Boolean)
    .join(' · ')
}

function SourceWarning({ children }: { children: string }): React.JSX.Element {
  return (
    <Group gap={4} wrap="nowrap">
      <WarningIcon aria-hidden size={14} weight="fill" className="shrink-0 text-proposal-4" />
      <Text size="xs" className="!text-foreground">
        {children}
      </Text>
    </Group>
  )
}

function SourceEntry({
  source,
  idea,
  state,
  conversations
}: ReviewSourcesProps & { source: SpecificationSource }): React.JSX.Element {
  const conversation = conversations.find(({ id }) => id === source.conversationId)
  return (
    <Stack component="li" gap={4}>
      <Checkbox
        classNames={{
          label: '!text-foreground',
          description: '!text-foreground-secondary',
          input: '!bg-background !border-foreground-secondary',
          icon: '!text-foreground'
        }}
        label={discussionName(source.conversationId, idea, conversations)}
        description={describeDiscussion(source, conversation)}
        checked={source.included}
        disabled={idea.archived}
        onChange={(event) =>
          void state.request({
            action: 'setSourceIncluded',
            ideaId: idea.id,
            conversationId: source.conversationId,
            included: event.currentTarget.checked
          })
        }
      />
      <Stack gap={2} pl={30}>
        {source.otherProject > 0 && (
          <SourceWarning>
            {`${plural(source.otherProject, 'message')} written without the Project that is attached now`}
          </SourceWarning>
        )}
        {source.unfinished > 0 && (
          <Text size="xs" className="!text-foreground-secondary">
            {`Left out: ${plural(source.unfinished, 'message')} without a completed reply`}
          </Text>
        )}
      </Stack>
    </Stack>
  )
}

/** Names the excluded discussions and what the draft loses with them. */
function LeftOut({
  sources,
  idea,
  conversations
}: Omit<ReviewSourcesProps, 'state'> & {
  sources: SpecificationSources
}): React.JSX.Element | null {
  const excluded = sources.discussions.filter(({ included }) => !included)
  if (!excluded.length) return null
  const parts = excluded.map(
    ({ conversationId, messages }) =>
      `${discussionName(conversationId, idea, conversations)} (${plural(messages, 'message')})`
  )
  if (sources.leftOutFindings > 0)
    parts.push(`${plural(sources.leftOutFindings, 'finding')} without other evidence`)
  return (
    <Text size="sm">{`Left out: ${parts.join(', ')}. Adopted decisions and confirmed answers stay in force.`}</Text>
  )
}

function SourceList(props: ReviewSourcesProps): React.JSX.Element | null {
  const reply = useSpecificationSources(props.idea, props.conversations)
  if (!reply) return null
  if (!reply.ok) return <Text role="alert">{reply.error}</Text>
  const sources = reply.specificationSources
  return (
    <Stack gap="md">
      <Text size="sm" role="status" aria-label="Included sources">
        {describeSources(sources)}
      </Text>
      <ul className="m-0 flex list-none flex-col gap-4 p-0" aria-label="Discussions">
        {sources.discussions.map((source) => (
          <SourceEntry key={source.conversationId} {...props} source={source} />
        ))}
      </ul>
      <LeftOut {...props} sources={sources} />
      {props.state.error && <Text role="alert">{props.state.error}</Text>}
    </Stack>
  )
}

/** Opens the discussions of an Idea, to choose which of them feed its Specification. */
export function ReviewSources(props: ReviewSourcesProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button
        variant="subtle"
        size="compact-sm"
        className="shrink-0 !text-foreground hover:!bg-foreground-secondary/20"
        leftSection={<ListChecksIcon aria-hidden size={16} />}
        onClick={() => setOpened(true)}
      >
        Review sources
      </Button>
      {opened && (
        <DialogFrame title="Specification sources" size="lg" onClose={() => setOpened(false)}>
          <SourceList {...props} />
        </DialogFrame>
      )}
    </>
  )
}
