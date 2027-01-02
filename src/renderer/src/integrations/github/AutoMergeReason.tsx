import { Text } from '@mantine/core'

export function AutoMergeReason({ message }: { message: string }): React.JSX.Element {
  return (
    <Text size="xs" role="status" className="!text-foreground-secondary">
      {message}
    </Text>
  )
}
