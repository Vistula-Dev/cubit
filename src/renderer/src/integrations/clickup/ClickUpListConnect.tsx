import { Button, Group, Stack, Text, TextInput } from '@mantine/core'
import { useState } from 'react'
import { parseClickUpLists } from './parseClickUpLists'
import { buttonClass, inputClasses } from './useClickUp'

interface ClickUpListConnectProps {
  initialIds: string[]
  connected: boolean
  busy: boolean
  onConnect: (ids: string[]) => Promise<void>
}

export function ClickUpListConnect({
  initialIds,
  connected,
  busy,
  onConnect
}: ClickUpListConnectProps): React.JSX.Element {
  const [value, setValue] = useState(initialIds.join(', '))
  const parsed = parseClickUpLists(value)
  return (
    <Stack
      component="form"
      gap="xs"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && parsed.ids.length && !parsed.error) void onConnect(parsed.ids)
      }}
    >
      <TextInput
        label="ClickUp List link or ID"
        description="Open your List in ClickUp and paste its full browser address. For multiple Lists, separate links or IDs with commas."
        placeholder="Paste a ClickUp List link here"
        classNames={{ ...inputClasses, error: '!text-danger' }}
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
        error={parsed.error}
      />
      {!value.trim() && (
        <Text size="xs" className="!text-foreground-secondary">
          Paste a List link above to enable Connect. Signing in alone does not connect this Project.
        </Text>
      )}
      <Group>
        <Button
          type="submit"
          className={buttonClass}
          loading={busy}
          disabled={busy || !parsed.ids.length || Boolean(parsed.error)}
        >
          {connected ? 'Update and import tasks' : 'Connect and import tasks'}
        </Button>
      </Group>
    </Stack>
  )
}
