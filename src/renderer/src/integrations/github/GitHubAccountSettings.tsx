import { Button, Code, Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, GithubLogoIcon } from '@phosphor-icons/react'
import type { GitHubAccount, GitHubReply } from '../../../../shared/integrations/github/contracts'
import { githubButtonClass, githubSecondaryButtonClass, useGitHubResource } from './useGitHub'
import { GitHubSignIn } from './GitHubSignIn'

function GitHubCliAccount({ account }: { account: GitHubAccount }): React.JSX.Element {
  return (
    <Group gap="sm" className="rounded-md border border-foreground-secondary/20 p-3">
      <GithubLogoIcon size={28} aria-hidden className="shrink-0 text-foreground" />
      <Stack gap={2} className="min-w-0">
        <Text size="sm" fw={500} className="break-all">
          @{account.login}
        </Text>
        <Text size="xs" className="!text-foreground-secondary">
          Signed in to GitHub
        </Text>
      </Stack>
    </Group>
  )
}

function GitHubCliStatus({
  reply,
  onCheck
}: {
  reply: Extract<GitHubReply, { ok: true }>
  onCheck: () => void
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
        <Text>Sign in to GitHub to publish branches and create pull requests.</Text>
        <GitHubSignIn onCheck={onCheck} />
        <Text size="sm">You can also sign in from your own terminal:</Text>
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

export function GitHubAccountDetails({
  reply,
  refresh,
  onRefresh
}: {
  reply: GitHubReply | null
  refresh: () => Promise<void>
  onRefresh?: () => void
}): React.JSX.Element {
  const check = async (): Promise<void> => {
    await refresh()
    onRefresh?.()
  }
  return (
    <Stack gap="sm" component="section" aria-label="GitHub integration">
      <Group justify="space-between">
        <Text size="sm" fw={600}>
          Account
        </Text>
        <Button
          size="compact-xs"
          aria-label="Refresh GitHub connection"
          className={githubSecondaryButtonClass}
          leftSection={<ArrowClockwiseIcon size={14} aria-hidden />}
          onClick={() => void check()}
        >
          Refresh
        </Button>
      </Group>
      {!reply ? (
        <Text>Checking GitHub CLI…</Text>
      ) : !reply.ok ? (
        <Text role="alert">{reply.error}</Text>
      ) : (
        <GitHubCliStatus reply={reply} onCheck={check} />
      )}
    </Stack>
  )
}

export function GitHubAccountSettings(): React.JSX.Element {
  const account = useGitHubResource({ action: 'account' }, 60000)
  return <GitHubAccountDetails {...account} />
}
