import { Stack } from '@mantine/core'
import { GitHubAccountSettings } from './github/GitHubAccountSettings'
import { ClickUpAccountSettings } from './clickup/ClickUpAccountSettings'

export function IntegrationSettings(): React.JSX.Element {
  return (
    <Stack>
      <GitHubAccountSettings />
      <ClickUpAccountSettings />
    </Stack>
  )
}
