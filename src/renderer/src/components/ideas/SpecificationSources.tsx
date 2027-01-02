import { Button, Group, Stack, Text } from '@mantine/core'
import type { SpecificationSources as Sources } from '../../../../shared/ideas/specificationSources'
import { buttonClass } from '../controlClasses'
import { discussionName } from './discussions/discussionName'
import type { IdeaWorkspaceProps } from './ideaViewProps'
import { describeSources } from './describeSources'
import { ReviewSources } from './ReviewSources'
import type { SpecificationDraftControls } from './useSpecificationDraft'
import { useSpecificationSources } from './useSpecificationSources'

interface DraftSourcesProps extends Pick<IdeaWorkspaceProps, 'idea' | 'conversations'> {
  draft: SpecificationDraftControls
  sources: Sources
}

function sourcesChanged(used: string[], { contributing }: Sources): boolean {
  return contributing.length !== used.length || contributing.some((id) => !used.includes(id))
}

/** Names what the shown draft really used, which a later selection does not change. */
function DraftSources({
  draft,
  sources,
  idea,
  conversations
}: DraftSourcesProps): React.JSX.Element | null {
  const used = draft.sourceConversationIds
  if (draft.pending || !used?.length) return null
  const names = used.map((id) => discussionName(id, idea, conversations)).join(', ')
  const outdated = !!draft.generated && sourcesChanged(used, sources)
  return (
    <Group gap="xs">
      <Text size="xs" className="!text-foreground-secondary">
        {`Drafted from ${names}.${outdated ? ' The included discussions have changed since.' : ''}`}
      </Text>
      {outdated && (
        <Button
          size="compact-xs"
          className={buttonClass}
          disabled={!draft.canGenerate}
          onClick={() => void draft.generate()}
        >
          Draft again
        </Button>
      )}
    </Group>
  )
}

/** Shows what the next draft is generated from and what the shown one was generated from. */
export function SpecificationSources({
  draft,
  ...props
}: Pick<IdeaWorkspaceProps, 'idea' | 'state' | 'conversations'> & {
  draft: SpecificationDraftControls
}): React.JSX.Element {
  const reply = useSpecificationSources(props.idea, props.conversations)
  const sources = reply?.ok ? reply.specificationSources : null
  return (
    <Stack component="section" aria-label="Specification sources" gap="xs" mb="md">
      <Group gap="xs" justify="space-between" align="start">
        <Text size="sm" className="flex-[1_1_16rem]">
          {sources && describeSources(sources)}
        </Text>
        <ReviewSources {...props} />
      </Group>
      {reply && !reply.ok && <Text role="alert">{reply.error}</Text>}
      {sources?.messages === 0 && (
        <Text size="sm" role="status">
          Nothing can be drafted, because no included discussion has a completed message.
        </Text>
      )}
      {sources && <DraftSources {...props} draft={draft} sources={sources} />}
    </Stack>
  )
}
