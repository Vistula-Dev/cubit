import { Anchor, Button, Group, PasswordInput, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { buttonClass, secondaryClass, inputClasses, useClickUp } from './useClickUp'

function TokenForm({
  busy,
  onConnect
}: {
  busy: boolean
  onConnect: (token: string) => Promise<boolean>
}): React.JSX.Element {
  const [token, setToken] = useState('')
  return (
    <Stack gap="xs">
      <PasswordInput
        label="Personal ClickUp API token"
        description="Stored encrypted by your operating system. Never shared with agents."
        classNames={inputClasses}
        value={token}
        onChange={(event) => setToken(event.currentTarget.value)}
        autoComplete="off"
      />
      <Button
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

export function ClickUpAccountSettings(): React.JSX.Element {
  const { snapshot, busy, error, run } = useClickUp()
  return (
    <Stack component="section" aria-label="ClickUp connection" gap="sm">
      <Text fw={600}>ClickUp</Text>
      <Text size="sm">
        {snapshot?.account
          ? `Connected as ${snapshot.account.name}`
          : 'Connect your personal account, then select Lists in each Project’s settings.'}
      </Text>
      <Anchor
        className="!text-foreground underline"
        href="https://app.clickup.com/settings/apps"
        target="_blank"
        rel="noreferrer"
      >
        Get a personal API token in ClickUp
      </Anchor>
      <TokenForm
        busy={busy}
        onConnect={async (token) => (await run({ action: 'connect', token })).ok}
      />
      <Group>
        <Button
          className={secondaryClass}
          disabled={busy || !snapshot?.account}
          onClick={() => void run({ action: 'disconnect' })}
        >
          Disconnect account
        </Button>
      </Group>
      <Text size="xs">Disconnecting preserves imported work and pauses syncing.</Text>
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}
