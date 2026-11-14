import { Stack, Text } from '@mantine/core'
import { GitHubAccountSettings } from './github/GitHubAccountSettings'
import { ClickUpAccountSettings } from './clickup/ClickUpAccountSettings'

export function IntegrationSettings(): React.JSX.Element {
  return (
    <Stack>
      <GitHubAccountSettings />
      <Text size="sm" className="!text-foreground-secondary">
        GitHub Issues uses this GitHub CLI account. Configure Issue repositories and progress labels
        in each {"Project's"} settings.
      </Text>
      <ClickUpAccountSettings />
    </Stack>
  )
}
