import { Anchor, Button, PasswordInput, Stack, Text } from '@mantine/core'
import { CheckCircleIcon } from '@phosphor-icons/react'
import { buttonClass, inputClasses, secondaryClass } from '../../components/controlClasses'
import { useTaskSourceControls } from '../taskSources/useTaskSourceControls'
import { IntegrationAccountCard } from '../IntegrationAccountCard'

interface TokenDraft {
  token: string
  setToken: (token: string) => void
}

interface ConnectProps extends TokenDraft {
  busy: boolean
  onConnect: (token: string) => Promise<boolean>
}

function TokenForm({ token, setToken, busy, onConnect }: ConnectProps): React.JSX.Element {
  return (
    <Stack gap="xs">
      <PasswordInput
        label="Personal ClickUp API token"
        description="Individual/testing use. Encrypted by your operating system; never shared with agents. Regenerate in ClickUp to revoke."
        classNames={inputClasses}
        value={token}
        onChange={(event) => setToken(event.currentTarget.value)}
        autoComplete="off"
      />
      <Button
        classNames={{ root: 'self-start' }}
        className={buttonClass}
        disabled={busy || !token.trim()}
        onClick={() =>
          void onConnect(token).then((saved) => {
            if (saved) setToken('')
          })
        }
      >
        Connect ClickUp
      </Button>
    </Stack>
  )
}

function ClickUpConnectedAccount({
  name,
  busy,
  onDisconnect
}: {
  name: string
  busy: boolean
  onDisconnect: () => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <IntegrationAccountCard
        icon={<CheckCircleIcon size={28} aria-hidden className="shrink-0 text-foreground" />}
        name={name}
        description="Connected to ClickUp"
      >
        <Button size="compact-xs" className={secondaryClass} disabled={busy} onClick={onDisconnect}>
          Disconnect
        </Button>
      </IntegrationAccountCard>
      <Text size="xs" className="!text-foreground-secondary">
        Disconnecting preserves imported work and pauses syncing.
      </Text>
    </Stack>
  )
}

function ClickUpConnectForm(props: ConnectProps): React.JSX.Element {
  return (
    <Stack gap="sm">
      <Text size="sm" className="!text-foreground-secondary">
        Connect your personal account, then select Lists in each Project’s settings.
      </Text>
      <Anchor
        size="sm"
        className="!text-foreground underline"
        href="https://app.clickup.com/settings/apps"
        target="_blank"
        rel="noreferrer"
      >
        Get a personal API token in ClickUp
      </Anchor>
      <TokenForm {...props} />
    </Stack>
  )
}

export function ClickUpAccountSettings({ token, setToken }: TokenDraft): React.JSX.Element {
  const { snapshot, busy, error, track } = useTaskSourceControls('clickup')
  const { clickup } = window.api.integrations
  return (
    <Stack component="section" aria-label="ClickUp connection" gap="sm">
      <Text size="sm" fw={600}>
        ClickUp
      </Text>
      {!snapshot ? (
        <Text size="sm">Checking ClickUp connection…</Text>
      ) : snapshot.account ? (
        <ClickUpConnectedAccount
          name={snapshot.account.name}
          busy={busy}
          onDisconnect={() => void track(() => clickup.request({ action: 'disconnect' }))}
        />
      ) : (
        <ClickUpConnectForm
          token={token}
          setToken={setToken}
          busy={busy}
          onConnect={async (token) =>
            (await track(() => clickup.request({ action: 'connect', token }))).ok
          }
        />
      )}
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}
