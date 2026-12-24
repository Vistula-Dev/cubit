import { Anchor, Button, Group, Stack, Text, Title } from '@mantine/core'
import { UploadSimpleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Idea } from '../../../../shared/ideas/ideas'
import { AssistantMarkdown } from '../../components/AssistantMarkdown'
import type { IdeaState } from '../../components/ideas/useIdeas'
import { PublicationModal } from '../taskSources/ProjectPublication'
import { secondaryClass } from '../../components/controlClasses'
import { useTaskSourceControls } from '../taskSources/useTaskSourceControls'

function IdeaBatchPublication({ idea }: { idea: Idea }): React.JSX.Element | null {
  const controls = useTaskSourceControls('clickup')
  const [open, setOpen] = useState(false)
  const batch = idea.breakdowns?.findLast(({ batch }) => batch)?.batch
  const snapshot = controls.snapshot
  const projectId = idea.projectId
  if (!batch || !projectId || !snapshot?.account) return null
  if (
    snapshot.projects.find(({ id }) => id === projectId)?.binding?.accountId !== snapshot.account.id
  )
    return null
  const unpublished = batch
    .map(({ workItemId }) => workItemId)
    .filter((id) => snapshot.localItems.some((item) => item.id === id))
  return (
    <Stack gap="xs" aria-label="ClickUp batch publication">
      <Text size="sm">
        {batch.length - unpublished.length} of {batch.length} Work Items from this batch are linked
        to ClickUp.
      </Text>
      <Group gap="xs">
        <Button
          className={secondaryClass}
          leftSection={<UploadSimpleIcon size={16} />}
          disabled={controls.busy || !unpublished.length}
          onClick={() => setOpen(true)}
        >
          Publish batch to ClickUp
        </Button>
        <Button
          className={secondaryClass}
          disabled={controls.busy || unpublished.length === batch.length}
          onClick={() =>
            void controls.track(() =>
              window.api.integrations.clickup.request({ action: 'publishDependencies', projectId })
            )
          }
        >
          Link missing blockers
        </Button>
      </Group>
      {controls.error && <Text role="alert">{controls.error}</Text>}
      <PublicationModal
        projectId={projectId}
        controls={controls}
        opened={open}
        onClose={() => setOpen(false)}
        initialSelection={unpublished}
      />
    </Stack>
  )
}

function ScopeProposal({
  idea,
  state,
  proposal
}: {
  idea: Idea
  state: IdeaState
  proposal: NonNullable<Idea['scopeProposals']>[number]
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  const revision = idea.revisions.find(({ id }) => id === proposal.acceptedRevisionId)
  const dismiss = async (): Promise<void> => {
    setPending(true)
    return await (async () => {
      await state.request({
        action: 'dismissScopeProposal',
        ideaId: idea.id,
        proposalId: proposal.id
      })
    })().finally(() => {
      setPending(false)
    })
  }
  return (
    <Stack gap="xs" className="rounded border border-foreground-secondary/40 p-3">
      <Text size="xs" className="!text-foreground-secondary">
        Detected {new Date(proposal.detectedAt).toLocaleString()} against specification revision{' '}
        {revision?.number ?? 'unknown'} ·{' '}
        <Anchor href={proposal.taskUrl} target="_blank" rel="noreferrer" size="xs">
          Open ClickUp task
        </Anchor>
      </Text>
      <div className="max-h-48 overflow-auto rounded bg-background-secondary p-3 text-sm break-words">
        <AssistantMarkdown content={proposal.content || 'No description.'} />
      </div>
      <Button
        className={`${secondaryClass} self-start`}
        disabled={pending || idea.archived}
        onClick={() => void dismiss()}
      >
        Mark addressed
      </Button>
    </Stack>
  )
}

function IdeaScopeProposals({
  idea,
  state
}: {
  idea: Idea
  state: IdeaState
}): React.JSX.Element | null {
  if (!idea.scopeProposals?.length) return null
  return (
    <Stack gap="sm" aria-label="ClickUp scope proposals">
      <Title order={4}>ClickUp scope proposals</Title>
      <Text size="sm">
        Amend and review the specification to adopt a change; the accepted work view then updates
        unstarted items or creates follow-ups. Proposed text is never sent to an agent directly.
      </Text>
      {idea.scopeProposals.map((proposal) => (
        <ScopeProposal key={proposal.id} idea={idea} state={state} proposal={proposal} />
      ))}
    </Stack>
  )
}

export function IdeaClickUp({ idea, state }: { idea: Idea; state: IdeaState }): React.JSX.Element {
  return (
    <>
      <IdeaBatchPublication idea={idea} />
      <IdeaScopeProposals idea={idea} state={state} />
    </>
  )
}
