import { useEffect, useState } from 'react'
import { Group, Stack, Text, Tooltip } from '@mantine/core'
import { CopyIcon, GitCommitIcon } from '@phosphor-icons/react'
import type { ConversationTurn } from '../../../../shared/conversations'
import type { Idea, IdeaReply, IdeaSource } from '../../../../shared/ideas/ideas'
import {
  describeResearchBaseline,
  researchCommit,
  type ResearchBaseline
} from '../../../../shared/ideas/researchBaseline'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { IconButton } from '../IconButton'
import { useTabActive } from '../workbench/tabContext'
import type { IdeaSourceProps } from './ideaViewProps'
import { SourceLinks } from './IdeaSources'

const withoutRepository = 'Without repository'

/** The repository state that the next message of an Idea will read, or null until it is known. */
function useNextBaseline(
  { id, projectId }: Pick<Idea, 'id' | 'projectId'>,
  turn: ConversationTurn | undefined
): IdeaReply<'researchBaseline'> | null {
  const active = useTabActive()
  const [result, setResult] = useState<{
    projectId: string
    reply: IdeaReply<'researchBaseline'>
  } | null>(null)
  const status = turn?.status
  useEffect(() => {
    if (!projectId || !active) return
    let latest = 0
    const load = (): void => {
      latest += 1
      const current = latest
      void window.api.ideas
        .request({ action: 'researchBaseline', ideaId: id })
        .catch(() => ({ ok: false, error: unavailableMessage }) as const)
        .then((reply) => {
          if (current === latest) setResult({ projectId, reply })
        })
    }
    load()
    window.addEventListener('focus', load)
    return () => {
      latest = -1
      window.removeEventListener('focus', load)
    }
  }, [id, projectId, active, status])
  if (!projectId) return { ok: true, researchBaseline: null }
  return result?.projectId === projectId ? result.reply : null
}

function nextBaselineText(reply: IdeaReply<'researchBaseline'> | null): string {
  if (!reply) return 'Reading repository…'
  if (!reply.ok) return reply.error
  return reply.researchBaseline
    ? describeResearchBaseline(reply.researchBaseline)
    : withoutRepository
}

/** Shows above a discussion what its next message will read. */
export function NextResearchBaseline({
  idea,
  turn
}: {
  /** Without a Project if the discussion does not read it. */
  idea: Pick<Idea, 'id' | 'projectId'>
  /** The latest Turn. The repository is read again when it starts or ends. */
  turn: ConversationTurn | undefined
}): React.JSX.Element {
  const reply = useNextBaseline(idea, turn)
  const baseline = reply?.ok ? reply.researchBaseline : null
  return (
    <Tooltip label={`The next message reads ${baseline?.repositoryPath}`} disabled={!baseline}>
      <Group
        role="group"
        aria-label="The next message reads"
        gap={4}
        wrap="nowrap"
        className="min-w-0 text-foreground-secondary"
      >
        <GitCommitIcon aria-hidden size={14} className="shrink-0" />
        <Text size="xs" className="min-w-0 break-words">
          {nextBaselineText(reply)}
        </Text>
      </Group>
    </Tooltip>
  )
}

/** Tells that the repository changed while a Turn read it. */
export function ChangedDuringResearch({
  baseline
}: {
  baseline: ResearchBaseline | null | undefined
}): React.JSX.Element | null {
  if (!baseline?.changedDuringResearch) return null
  return (
    <Text size="xs" className="!text-foreground-secondary">
      {describeResearchBaseline(baseline)}
    </Text>
  )
}

function repositoryName({ repositoryPath }: ResearchBaseline): string {
  return repositoryPath.split(/[\\/]/).findLast(Boolean) ?? repositoryPath
}

/** One Turn that a finding comes from, with the repository state that it read. */
function TurnEvidence({
  sources,
  conversations,
  onSource
}: IdeaSourceProps & { sources: IdeaSource[] }): React.JSX.Element {
  const conversation = conversations.find(({ id }) => id === sources[0].conversationId)
  const turn = conversation?.turns.find(({ id }) => id === sources[0].turnId)
  const baseline = turn?.researchBaseline
  const commit = baseline ? researchCommit(baseline) : null
  const read = baseline
    ? `${repositoryName(baseline)} · ${describeResearchBaseline(baseline)}`
    : baseline === null
      ? withoutRepository
      : turn && 'Repository not recorded'
  return (
    <Group gap="xs" wrap="nowrap">
      <SourceLinks sources={sources} conversations={conversations} onSource={onSource} />
      <Text size="xs" className="!text-foreground-secondary min-w-0 flex-1 break-words">
        {[conversation?.title ?? 'Conversation', read].filter(Boolean).join(' · ')}
      </Text>
      {baseline && (
        <IconButton
          label="Copy full commit"
          icon={<CopyIcon aria-hidden size={16} />}
          disabled={!commit}
          onClick={() => void navigator.clipboard.writeText(commit!)}
        />
      )}
    </Group>
  )
}

/** The evidence of a finding, grouped by the Turns that it comes from. */
export function FindingSources({
  sources,
  ...props
}: IdeaSourceProps & { sources: IdeaSource[] }): React.JSX.Element {
  const turns = Map.groupBy(sources, ({ turnId }) => turnId)
  return (
    <Stack gap={4}>
      {[...turns].map(([turnId, sources]) => (
        <TurnEvidence key={turnId} sources={sources} {...props} />
      ))}
    </Stack>
  )
}
