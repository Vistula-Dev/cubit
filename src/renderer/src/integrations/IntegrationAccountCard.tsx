import { Group, Stack, Text } from '@mantine/core'
import type { ReactNode } from 'react'

interface IntegrationAccountCardProps {
  icon: ReactNode
  name: string
  description: string
  children?: ReactNode
}

export function IntegrationAccountCard({
  icon,
  name,
  description,
  children
}: IntegrationAccountCardProps): React.JSX.Element {
  return (
    <Group gap="sm" wrap="nowrap" className="rounded-md border border-foreground-secondary/20 p-3">
      {icon}
      <Stack gap={2} className="min-w-0 grow">
        <Text size="sm" fw={500} className="break-all">
          {name}
        </Text>
        <Text size="xs" className="!text-foreground-secondary">
          {description}
        </Text>
      </Stack>
      {children}
    </Group>
  )
}
