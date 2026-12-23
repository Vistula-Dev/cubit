import { Paper, Stack, Text } from '@mantine/core'
import type { DifficultyEstimate } from '../../../../../shared/workItems/difficultyEstimate'

interface EstimateMetricProps {
  label: string
  value: EstimateMetricValue
}

type EstimateMetricValue =
  | DifficultyEstimate['difficulty']
  | DifficultyEstimate['modelCategory']
  | DifficultyEstimate['reasoningEffort']
  | DifficultyEstimate['uncertainty']

const estimateColorByValue: Record<EstimateMetricValue, string> = {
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

function EstimateMetric({ label, value }: EstimateMetricProps): React.JSX.Element {
  const color = estimateColorByValue[value]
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

export function EstimateMetrics({ estimate }: { estimate: DifficultyEstimate }): React.JSX.Element {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <EstimateMetric label="Difficulty" value={estimate.difficulty} />
      <EstimateMetric label="Model category" value={estimate.modelCategory} />
      <EstimateMetric label="Reasoning effort" value={estimate.reasoningEffort} />
      <EstimateMetric label="Uncertainty" value={estimate.uncertainty} />
    </div>
  )
}

export function EstimateDetails({
  estimate,
  showMetrics = true
}: {
  estimate: DifficultyEstimate
  showMetrics?: boolean
}): React.JSX.Element {
  return (
    <Stack gap="md">
      {showMetrics && <EstimateMetrics estimate={estimate} />}
      <div>
        <Text fw={700}>Rationale</Text>
        <Text>{estimate.rationale}</Text>
      </div>
      <div>
        <Text fw={700}>Missing context</Text>
        <Text>{estimate.missingContext || 'No missing context reported.'}</Text>
      </div>
      <div>
        <Text fw={700}>Execution limits</Text>
        <Text>Wall clock: {estimate.executionLimits.wallClockMinutes} minutes</Text>
      </div>
    </Stack>
  )
}
