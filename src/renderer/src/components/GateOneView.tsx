import { Button, Group, Paper, Stack, Text, Textarea, Title } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useTabValue } from './tabContext'
import {
  getCurrentExecutionProposal,
  getCurrentImplementationPlanCorrection,
  getCurrentImplementationPlanVersions
} from '../../../shared/workItemTimeline'
import type { WorkItem } from '../models/WorkItem'
import { convertHtmlToMarkdown } from '../utils/convertHtmlToMarkdown'
import { AssistantMarkdown } from './AssistantMarkdown'
import { ProposalDetails } from './ExecutionProposalView'

interface GateOneViewProps {
  onDecide: (decision: 'accept' | 'reject', comment?: string) => Promise<string | null>
  onOpenImplementation: () => Promise<string | null>
  workItem: WorkItem
}

function WorkItemEvidence({ workItem }: { workItem: WorkItem }): React.JSX.Element {
  const [description, setDescription] = useState('')

  useEffect(() => {
    let current = true
    void convertHtmlToMarkdown(workItem.description)
      .then((markdown) => {
        if (current) setDescription(markdown)
      })
      .catch(() => {
        if (current) setDescription(workItem.description)
      })
    return () => {
      current = false
    }
  }, [workItem.description])

  return (
    <Paper className="bg-background" p="md" withBorder>
      <Title order={3}>{workItem.name}</Title>
      {description ? (
        <AssistantMarkdown content={description} />
      ) : (
        <Text c="dimmed">No description provided.</Text>
      )}
    </Paper>
  )
}

function GateDecisionControl({
  onDecide,
  onError,
  workItemId
}: Pick<GateOneViewProps, 'onDecide'> & {
  onError: (error: string | null) => void
  workItemId: string
}): React.JSX.Element {
  const [comment, setComment] = useTabValue(`gate-comment-${workItemId}`, '')
  const [submitting, setSubmitting] = useState(false)

  const decide = async (decision: 'accept' | 'reject'): Promise<void> => {
    const rejectionComment = comment.trim()
    if (decision === 'reject' && !rejectionComment) {
      onError('A rejection comment is required.')
      return
    }
    onError(null)
    setSubmitting(true)
    try {
      const error = await onDecide(decision, rejectionComment || undefined)
      onError(error)
      if (!error) setComment('')
    } catch {
      onError('Gate 1 decision controls are unavailable.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Stack className="border-t border-foreground-secondary pt-4" gap="xs">
      <Textarea
        autosize
        disabled={submitting}
        label="Rejection comment"
        minRows={4}
        onChange={(event) => setComment(event.currentTarget.value)}
        placeholder="Explain what must change before this plan can be accepted."
        value={comment}
      />
      <Group>
        <Button disabled={submitting} onClick={() => void decide('accept')} type="button">
          Accept plan
        </Button>
        <Button
          className="bg-danger text-foreground hover:!bg-danger"
          disabled={submitting || !comment.trim()}
          onClick={() => void decide('reject')}
          type="button"
        >
          Reject with comment
        </Button>
      </Group>
    </Stack>
  )
}

export function GateOneView({
  onDecide,
  onOpenImplementation,
  workItem
}: GateOneViewProps): React.JSX.Element {
  const proposal = getCurrentExecutionProposal(workItem.timeline)
  const plan = getCurrentImplementationPlanVersions(workItem.timeline).at(-1)?.payload
  const correction = getCurrentImplementationPlanCorrection(workItem.timeline)
  const ready = workItem.lifecycleState === 'implementation_plan_ready'
  const [decisionError, setDecisionError] = useState<string | null>(null)

  return (
    <Paper className="bg-background-secondary" p="md" withBorder>
      <Stack>
        <Title order={2}>Gate 1</Title>
        <Text c="dimmed">Review the complete evidence package before implementation.</Text>
        <section>
          <Title mb="xs" order={3}>
            Work Item
          </Title>
          <WorkItemEvidence workItem={workItem} />
        </section>
        <section>
          <Title mb="xs" order={3}>
            Execution Proposal
          </Title>
          {proposal && <ProposalDetails proposal={proposal} />}
        </section>
        <section>
          <Title mb="xs" order={3}>
            Implementation Plan
          </Title>
          {plan && <AssistantMarkdown content={plan} />}
        </section>
        {ready ? (
          <GateDecisionControl
            onDecide={onDecide}
            onError={setDecisionError}
            workItemId={workItem.id}
          />
        ) : (
          <Text c="dimmed">
            {workItem.lifecycleState === 'implementation_pending'
              ? 'This Implementation Plan has been accepted.'
              : correction
                ? 'This Implementation Plan was rejected. Check the Implementation Plan page for regeneration status.'
                : 'Gate 1 is not ready for a decision.'}
          </Text>
        )}
        {[
          'implementation_pending',
          'implementing',
          'implementation_paused',
          'implementation_failed',
          'implementation_cancelled',
          'checking',
          'checks_failed',
          'implementation_complete'
        ].includes(workItem.lifecycleState) && (
          <Button onClick={() => void onOpenImplementation().then(setDecisionError)} type="button">
            Open Implementation Run
          </Button>
        )}
        {decisionError && (
          <Text className="text-danger" role="alert" size="sm">
            {decisionError}
          </Text>
        )}
      </Stack>
    </Paper>
  )
}
