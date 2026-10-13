import { Group, Progress, Stack, Text, Tooltip } from '@mantine/core'

interface UsageLimitProps {
  name: string
  resetsAt?: number | null
  usedPercent: number
}

export default function UsageLimit({
  name,
  resetsAt,
  usedPercent
}: UsageLimitProps): React.JSX.Element {
  const remaining = Math.max(0, Math.min(100, 100 - usedPercent))
  const detail = `${name}: ${remaining}% remaining, ${usedPercent}% used`
  return (
    <Stack gap={6}>
      <Group justify="space-between" gap="xs">
        <Text size="sm" fw={500}>
          {name}
        </Text>
        <Text size="sm" className="tabular-nums">
          {remaining}% left
        </Text>
      </Group>
      <Tooltip label={detail}>
        <Progress
          role="progressbar"
          aria-label={`${name} remaining allowance`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={remaining}
          aria-valuetext={detail}
          classNames={{ root: '!bg-foreground-secondary/15' }}
          color="var(--color-foreground-secondary)"
          radius="xl"
          size={7}
          value={remaining}
        />
      </Tooltip>
      <Text size="xs" className="text-foreground-secondary">
        {usedPercent}% used
        {resetsAt != null && ` · Resets ${new Date(resetsAt * 1000).toLocaleString()}`}
      </Text>
    </Stack>
  )
}
