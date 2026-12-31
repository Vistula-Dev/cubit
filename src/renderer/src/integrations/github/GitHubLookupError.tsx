import { Button, Group, Text } from '@mantine/core'
import { ArrowClockwiseIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { buttonClass } from '../../components/controlClasses'

/** Says why GitHub could not be checked and offers to check it again. */
export function GitHubLookupError({
  error,
  onRetry
}: {
  error: string
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Group
      role="alert"
      gap="sm"
      className="w-full rounded-lg border border-danger/60 bg-danger/10 p-3"
    >
      <WarningCircleIcon size={20} weight="fill" className="shrink-0 text-danger" aria-hidden />
      <div className="min-w-48 flex-1">
        <Text size="sm" className="!font-semibold !text-foreground">
          Could not check GitHub
        </Text>
        <Text size="xs" className="break-words !text-foreground-secondary">
          {error}
        </Text>
      </div>
      <Button
        size="xs"
        className={buttonClass}
        leftSection={<ArrowClockwiseIcon aria-hidden size={14} />}
        onClick={onRetry}
      >
        Try again
      </Button>
    </Group>
  )
}
