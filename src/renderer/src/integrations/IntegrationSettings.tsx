import { Stack } from '@mantine/core'
import { GitHubAccountSettings } from './github/GitHubAccountSettings'

export function IntegrationSettings(): React.JSX.Element {
  return (
    <Stack>
      <GitHubAccountSettings />
    </Stack>
  )
}
