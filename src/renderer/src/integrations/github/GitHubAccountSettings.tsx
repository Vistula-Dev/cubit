import { Avatar, Button, Code, Group, Stack, Text } from '@mantine/core'
import { GithubLogoIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { GitHubReply, GitHubRequest } from '../../../../shared/integrations/github/contracts'
import { githubButtonClass, useGitHubAction, useGitHubResource } from './useGitHub'

function GitHubSignIn({
  configured,
  onStarted
}: {
  configured: boolean
  onStarted: () => void
}): React.JSX.Element {
  const action = useGitHubAction()
  return (
    <Stack gap="xs">
      <Button
        className={githubButtonClass}
        leftSection={<GithubLogoIcon aria-hidden size={18} />}
        loading={action.busy}
        disabled={!configured || action.busy}
        onClick={() =>
          void action.run({ action: 'signIn' }).then((reply) => {
            if (reply.ok) onStarted()
          })
        }
      >
        Connect GitHub
      </Button>
      {!configured && (
        <Text size="sm">GitHub connection is not available in this build of Cubit.</Text>
      )}
      {action.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  )
}

function useDeviceAuthorization(
  device: Extract<GitHubReply, { ok: true }>['device'],
  onChanged: () => void
): string {
  const [error, setError] = useState('')
  useEffect(() => {
    if (!device) return
    let current = true
    let polling = false
    const timer = setInterval(() => {
      if (polling) return
      polling = true
      void window.api.integrations.github
        .request({ action: 'pollSignIn' })
        .then((result) => {
          if (!current) return
          if (!result.ok) {
            setError(result.error)
            clearInterval(timer)
          } else if (!result.device) onChanged()
        })
        .catch(() => {
          if (current) setError('Could not check sign-in. Retry shortly.')
        })
        .finally(() => {
          polling = false
        })
    }, device.interval)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [device, onChanged])
  return error
}

function GitHubDeviceCode({
  reply,
  onChanged
}: {
  reply: Extract<GitHubReply, { ok: true }>
  onChanged: () => void
}): React.JSX.Element {
  const device = reply.device
  const error = useDeviceAuthorization(device, onChanged)
  if (!device) return <></>
  return (
    <Stack gap="xs">
      <Text>
        Enter <Code className="!bg-background-secondary !text-foreground">{device.userCode}</Code>{' '}
        at{' '}
        <a
          className="underline"
          href="https://github.com/login/device"
          target="_blank"
          rel="noreferrer"
        >
          github.com/login/device
        </a>
        .
      </Text>
      <Text size="xs">
        Waiting for authorization. Code expires at {new Date(device.expiresAt).toLocaleTimeString()}
        .
      </Text>
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}

function GitHubAccountActions({
  configured,
  onChanged
}: {
  configured: boolean
  onChanged: () => void
}): React.JSX.Element {
  const action = useGitHubAction()
  const perform = async (request: GitHubRequest): Promise<void> => {
    if ((await action.run(request)).ok) onChanged()
  }
  return (
    <Stack gap="xs">
      <Group>
        <Button
          className={githubButtonClass}
          disabled={action.busy || !configured}
          onClick={() => void perform({ action: 'signIn' })}
        >
          Reconnect
        </Button>
        <Button
          className={githubButtonClass}
          disabled={action.busy}
          onClick={() => void perform({ action: 'signOut' })}
        >
          Sign out
        </Button>
      </Group>
      {action.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  )
}

function ConnectedGitHubAccount({
  reply,
  onChanged
}: {
  reply: Extract<GitHubReply, { ok: true }>
  onChanged: () => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Group>
        <Avatar
          src={reply.account?.avatarUrl}
          alt=""
          classNames={{ placeholder: '!bg-background-secondary !text-foreground' }}
        />
        <Text>@{reply.account?.login}</Text>
      </Group>
      <Text size="sm">
        Connected. Install the Cubit GitHub App on the repositories you want to use.
        {reply.expiresAt && ` Session expires at ${new Date(reply.expiresAt).toLocaleString()}.`}
      </Text>
      <GitHubAccountActions configured={reply.configured ?? false} onChanged={onChanged} />
    </Stack>
  )
}

export function GitHubAccountSettings(): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({ action: 'account' })
  return (
    <Stack gap="sm" component="section" aria-label="GitHub integration">
      <Text fw={600}>GitHub</Text>
      {!reply ? (
        <Text>Loading GitHub connection…</Text>
      ) : !reply.ok ? (
        <Text role="alert">{reply.error}</Text>
      ) : (
        <>
          {reply.account ? (
            <ConnectedGitHubAccount reply={reply} onChanged={refresh} />
          ) : (
            <GitHubSignIn configured={reply.configured ?? false} onStarted={refresh} />
          )}
          <GitHubDeviceCode key={reply.device?.userCode} reply={reply} onChanged={refresh} />
        </>
      )}
    </Stack>
  )
}
