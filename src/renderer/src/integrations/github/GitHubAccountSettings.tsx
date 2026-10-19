import { Avatar, Button, Code, Group, Stack, Text } from '@mantine/core'
import type { GitHubAccount, GitHubReply } from '../../../../shared/integrations/github/contracts'
import { githubButtonClass, useGitHubResource } from './useGitHub'

function GitHubCliAccount({ account }: { account: GitHubAccount }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Group>
        <Avatar
          src={account.avatarUrl}
          alt=""
          classNames={{ placeholder: '!bg-background-secondary !text-foreground' }}
        />
        <Text>@{account.login}</Text>
      </Group>
      <Text size="sm">
        Connected through GitHub CLI. Manage accounts with gh auth login, gh auth switch, or gh auth
        logout in a terminal.
      </Text>
    </Stack>
  )
}

function GitHubCliStatus({
  reply
}: {
  reply: Extract<GitHubReply, { ok: true }>
}): React.JSX.Element {
  if (reply.cliStatus === 'missing')
    return (
      <Stack gap="xs">
        <Text>Install GitHub CLI, then restart Cubit.</Text>
        <Button
          component="a"
          href="https://cli.github.com/"
          target="_blank"
          rel="noreferrer"
          className={githubButtonClass}
        >
          Install GitHub CLI
        </Button>
      </Stack>
    )
  if (!reply.account)
    return (
      <Stack gap="xs">
        <Text>Sign in using GitHub CLI in a terminal, then refresh here:</Text>
        <Code block className="!bg-background-secondary !text-foreground">
          gh auth login --hostname github.com
        </Code>
        <Text size="sm">For HTTPS Git publishing, also run:</Text>
        <Code block className="!bg-background-secondary !text-foreground">
          gh auth setup-git
        </Code>
      </Stack>
    )
  return <GitHubCliAccount account={reply.account} />
}

export function GitHubAccountSettings(): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({ action: 'account' }, 60000)
  return (
    <Stack gap="sm" component="section" aria-label="GitHub integration">
      <Text fw={600}>GitHub</Text>
      {!reply ? (
        <Text>Checking GitHub CLI…</Text>
      ) : !reply.ok ? (
        <Text role="alert">{reply.error}</Text>
      ) : (
        <GitHubCliStatus reply={reply} />
      )}
      <Button className={githubButtonClass} onClick={() => void refresh()}>
        Refresh GitHub connection
      </Button>
    </Stack>
  )
}
