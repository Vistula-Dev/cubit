import { Button, Code, Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, GithubLogoIcon } from '@phosphor-icons/react'
import type { GitHubAccount, GitHubReply } from '../../../../shared/integrations/github/contracts'
import { useGitHubResource } from './useGitHub'
import { GitHubSignIn } from './GitHubSignIn'
import { IntegrationAccountCard } from '../IntegrationAccountCard'
import { buttonClass, secondaryClass } from '../../components/controlClasses'

function GitHubCliAccount({ account }: { account: GitHubAccount }): React.JSX.Element {
  return (
    <IntegrationAccountCard
      icon={<GithubLogoIcon size={28} aria-hidden className="shrink-0 text-foreground" />}
      name={`@${account.login}`}
      description="Signed in to GitHub"
    />
  )
}

function GitHubCliStatus({
  reply,
  onCheck
}: {
  reply: Extract<GitHubReply<'account'>, { ok: true }>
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
          className={buttonClass}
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
  reply: GitHubReply<'account'> | null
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
          GitHub
        </Text>
        <Button
          size="compact-xs"
          aria-label="Refresh GitHub connection"
          className={secondaryClass}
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
