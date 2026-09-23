import { Paper, Stack, Text, Title } from '@mantine/core'
import {
  getCurrentExecutionProposalFailure,
  getLatestExecutionProposal
} from '@renderer/models/agentRuns'
import type { WorkItem } from '@renderer/models/WorkItem'
import type { ExecutionProposalRunSnapshot } from '../../../shared/agentRuns'
import type { ExecutionProposal } from '../../../shared/executionProposal'
import { ExecutionProposalControl } from './ExecutionProposalControl'

interface ExecutionProposalViewProps {
  activeRun: ExecutionProposalRunSnapshot | null
  anotherRunActive: boolean
  hasRepository: boolean
  onCancel: (runId: string) => void
  onGenerate: (provider: 'ollama' | 'lmstudio', model: string) => Promise<string | null>
  workItem: WorkItem
}

interface ProposalMetricProps {
  label: string
  value: ProposalMetricValue
}

type ProposalMetricValue =
  | ExecutionProposal['difficulty']
  | ExecutionProposal['modelCategory']
  | ExecutionProposal['reasoningEffort']
  | ExecutionProposal['uncertainty']

const proposalColorByValue: Record<ProposalMetricValue, string> = {
  trivial: 'var(--color-proposal-1)',
  fast: 'var(--color-proposal-1)',
  low: 'var(--color-proposal-1)',
  easy: 'var(--color-proposal-2)',
  medium: 'var(--color-proposal-3)',
  balanced: 'var(--color-proposal-3)',
  high: 'var(--color-proposal-4)',
  very_high: 'var(--color-proposal-5)',
  strong: 'var(--color-proposal-5)',
  monumental: 'var(--color-proposal-6)',
  colossal: 'var(--color-proposal-6)',
  absurd: 'var(--color-proposal-7)'
}

function formatLabel(value: string): string {
  return value.replaceAll('_', ' ').replace(/^./, (character) => character.toUpperCase())
}

function ProposalMetric({ label, value }: ProposalMetricProps): React.JSX.Element {
  const color = proposalColorByValue[value]
  return (
    <Paper
      p="sm"
      style={{
        backgroundColor: `color-mix(in srgb, ${color} 14%, var(--color-background))`,
        borderTop: `0.25rem solid ${color}`
      }}
      withBorder
    >
      <Text c="dimmed" size="xs">
        {label}
      </Text>
      <Text fw={700}>{formatLabel(value)}</Text>
    </Paper>
  )
}

export function ProposalDetails({ proposal }: { proposal: ExecutionProposal }): React.JSX.Element {
  return (
    <Stack gap="md">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ProposalMetric label="Difficulty" value={proposal.difficulty} />
        <ProposalMetric label="Model category" value={proposal.modelCategory} />
        <ProposalMetric label="Reasoning effort" value={proposal.reasoningEffort} />
        <ProposalMetric label="Uncertainty" value={proposal.uncertainty} />
      </div>
      <div>
        <Text fw={700}>Rationale</Text>
        <Text>{proposal.rationale}</Text>
      </div>
      <div>
        <Text fw={700}>Missing context</Text>
        <Text>{proposal.missingContext || 'No missing context reported.'}</Text>
      </div>
      <div>
        <Text fw={700}>Execution limits</Text>
        <Text>Wall clock: {proposal.executionLimits.wallClockMinutes} minutes</Text>
      </div>
    </Stack>
  )
}

export function ExecutionProposalView({
  activeRun,
  anotherRunActive,
  hasRepository,
  onCancel,
  onGenerate,
  workItem
}: ExecutionProposalViewProps): React.JSX.Element {
  const proposal = getLatestExecutionProposal(workItem)
  const failure = getCurrentExecutionProposalFailure(workItem)

  return (
    <Paper className="bg-background-secondary" p="md" withBorder>
      <Stack>
        <Title order={2}>Execution proposal</Title>
        {activeRun?.status === 'running' && <Text>Generating execution proposal…</Text>}
        {failure && (
          <Text className="text-danger" role="alert">
            {failure}
          </Text>
        )}
        {proposal ? (
          <ProposalDetails proposal={proposal} />
        ) : (
          !failure && <Text c="dimmed">No execution proposal has been generated yet.</Text>
        )}
        {!proposal && (
          <ExecutionProposalControl
            activeRun={activeRun}
            anotherRunActive={anotherRunActive}
            hasRepository={hasRepository}
            onCancel={onCancel}
            onGenerate={onGenerate}
          />
        )}
      </Stack>
    </Paper>
  )
}
