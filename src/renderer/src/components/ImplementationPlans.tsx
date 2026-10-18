import { Anchor, Badge, Button, Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, ArrowRightIcon, FileTextIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { isConversationTurnActive, type Conversation } from '../../../shared/conversations'
import {
  extractImplementationPlan,
  getPlanningProposal,
  getSavedPlans
} from '../../../shared/planning'
import { usePlanningContext } from '../utils/usePlanningContext'
import { AssistantMarkdown } from './AssistantMarkdown'
import { useSupportingPanel } from './supportingPanelContext'

function useOpenPlan(
  conversation: Conversation,
  planId: string,
  title = 'Implementation plan'
): () => void {
  const { show } = useSupportingPanel()
  return () =>
    show({
      id: `plan:${planId}`,
      title,
      content: <ImplementationPlanViewer conversation={conversation} planId={planId} />
    })
}

function usePlanAcceptance(
  conversationId: string,
  proposalId: string
): { busy: boolean; error: string | null; accept: () => Promise<void> } {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const accept = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.conversations.request({
        action: 'acceptPlanning',
        conversationId,
        proposalId
      })
      if (!reply.ok) throw new Error(reply.error)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Plan could not be accepted.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, accept }
}

function PlanAcceptAction({
  busy,
  active,
  accept,
  label
}: {
  busy: boolean
  active: boolean
  accept: () => Promise<void>
  label: string
}): React.JSX.Element {
  return (
    <Button
      radius="xl"
      aria-label="Accept implementation plan"
      className="!bg-foreground !text-background"
      disabled={busy || active}
      loading={busy}
      rightSection={<ArrowRightIcon aria-hidden size={16} />}
      onClick={() => void accept()}
    >
      {label}
    </Button>
  )
}

export function AcceptPlanButton({
  conversation,
  proposalId,
  disabled = false
}: {
  conversation: Conversation
  proposalId: string
  disabled?: boolean
}): React.JSX.Element {
  const { busy, error, accept } = usePlanAcceptance(conversation.id, proposalId)
  return (
    <Stack gap="xs">
      <PlanAcceptAction
        busy={busy}
        active={disabled || isConversationTurnActive(conversation.turns.at(-1))}
        accept={accept}
        label="Accept implementation plan"
      />
      {error && (
        <Text role="alert" className="text-danger">
          {error}
        </Text>
      )}
    </Stack>
  )
}

function PlanActionButtons({
  conversation,
  busy,
  open,
  accept
}: {
  conversation: Conversation
  busy: boolean
  open: () => void
  accept: () => Promise<void>
}): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label="Implementation plan actions"
      className="overflow-hidden rounded-full"
    >
      <Button.Group>
        <Button
          radius="xl"
          aria-label="Open implementation plan"
          className="!bg-background-secondary !text-foreground hover:!bg-foreground/10"
          leftSection={<FileTextIcon />}
          onClick={open}
        >
          Open plan
        </Button>
        <PlanAcceptAction
          busy={busy}
          active={isConversationTurnActive(conversation.turns.at(-1))}
          accept={accept}
          label="Accept plan"
        />
      </Button.Group>
    </div>
  )
}

export function PlanActionGroup({
  conversation,
  proposalId
}: {
  conversation: Conversation
  proposalId: string
}): React.JSX.Element {
  const open = useOpenPlan(conversation, proposalId)
  const { busy, error, accept } = usePlanAcceptance(conversation.id, proposalId)
  return (
    <Stack align="center" gap="xs" className="py-2">
      <PlanActionButtons conversation={conversation} busy={busy} open={open} accept={accept} />
      {error && (
        <Text role="alert" className="text-danger">
          {error}
        </Text>
      )}
    </Stack>
  )
}

export function RetryPlanningButton({
  retry,
  disabled
}: {
  retry: () => Promise<void>
  disabled: boolean
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  return (
    <Group justify="center" className="py-2">
      <Button
        variant="subtle"
        size="xs"
        radius="xl"
        className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary"
        leftSection={<ArrowClockwiseIcon aria-hidden size={14} />}
        disabled={disabled || busy}
        loading={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await retry().catch(() => undefined)
          } finally {
            setBusy(false)
          }
        }}
      >
        Retry planning
      </Button>
    </Group>
  )
}

export function PlanMessageLink({
  conversation,
  planId,
  message
}: {
  conversation: Conversation
  planId: string
  message: string
}): React.JSX.Element {
  const open = useOpenPlan(conversation, planId)
  return (
    <Anchor
      component="button"
      className="!text-foreground underline underline-offset-4"
      onClick={open}
    >
      {message}
    </Anchor>
  )
}

export function ImplementationPlanViewer({
  conversation: initial,
  planId
}: {
  conversation: Conversation
  planId: string
}): React.JSX.Element {
  const { conversation, workItem } = usePlanningContext(initial)
  const proposal = workItem ? getPlanningProposal(conversation, workItem) : null
  const versions = workItem ? getSavedPlans(workItem) : []
  const saved = versions.find((plan) => plan.id === planId) ?? (!proposal ? versions.at(-1) : null)
  const currentProposal = saved?.id === planId ? null : proposal
  const original = initial.turns.find(({ id }) => id === planId)
  const content =
    currentProposal?.content ??
    saved?.content ??
    original?.implementationPlan ??
    (original && extractImplementationPlan(original.assistantText))
  return (
    <div className="flex h-full min-h-0 flex-col" aria-label="Implementation plan viewer">
      <Group className="mb-3 shrink-0 border-b border-foreground-secondary/30 pb-3">
        <Badge className="!bg-foreground !text-background !normal-case" size="lg">
          {currentProposal || !saved ? 'Proposal' : `Version ${saved.version}`}
        </Badge>
      </Group>
      <div className="implementation-plan min-h-0 flex-1 overflow-auto pb-4">
        {content && <AssistantMarkdown content={content} />}
      </div>
      {currentProposal && conversation && (
        <div className="shrink-0">
          <AcceptPlanButton conversation={conversation} proposalId={currentProposal.id} />
        </div>
      )}
    </div>
  )
}

export function PlanAttachment({
  conversation,
  planId,
  label = 'Open implementation plan'
}: {
  conversation: Conversation
  planId: string
  label?: string
}): React.JSX.Element {
  const open = useOpenPlan(conversation, planId, label)
  return (
    <Button
      className="!bg-background !text-foreground hover:!bg-foreground/10"
      fullWidth
      classNames={{ label: 'min-w-0 truncate', inner: 'justify-start' }}
      leftSection={<FileTextIcon />}
      onClick={open}
    >
      {label}
    </Button>
  )
}

export function ImplementationPlans({
  conversation: initial
}: {
  conversation: Conversation
}): React.JSX.Element {
  const { conversation, workItem } = usePlanningContext(initial)
  const proposal = workItem ? getPlanningProposal(conversation, workItem) : null
  const versions = workItem ? getSavedPlans(workItem).toReversed() : []
  return (
    <Stack component="section" aria-label="Implementation plans" gap="xs">
      {!proposal && versions.length === 0 && (
        <Text size="sm" className="!text-foreground-secondary">
          No implementation plans yet
        </Text>
      )}
      {conversation && proposal && (
        <PlanAttachment conversation={conversation} planId={proposal.id} label="Current proposal" />
      )}
      {conversation &&
        versions.map((plan) => (
          <PlanAttachment
            key={plan.id}
            conversation={conversation}
            planId={plan.id}
            label={`Version ${plan.version} · ${new Date(plan.timestamp).toLocaleString()}`}
          />
        ))}
    </Stack>
  )
}
