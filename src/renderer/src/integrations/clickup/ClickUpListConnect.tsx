import { Button, Group, Stack, Text, TextInput } from '@mantine/core'
import { useState } from 'react'
import { parseClickUpLists } from './parseClickUpLists'
import { buttonClass, inputClasses } from '../../components/controlClasses'

interface ClickUpListConnectProps {
  busy: boolean
  onConnect: (ids: string[]) => Promise<string | null>
}

export function ClickUpListConnect({
  busy,
  onConnect
}: ClickUpListConnectProps): React.JSX.Element {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const parsed = parseClickUpLists(value)
  return (
    <Stack
      component="form"
      gap="xs"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && parsed.ids.length && !parsed.error) void onConnect(parsed.ids).then(setError)
      }}
    >
      <TextInput
        spellCheck={false}
        label="ClickUp List link or ID"
        description="Open your List in ClickUp and paste its full browser address. For multiple Lists, separate links or IDs with commas."
        placeholder="Paste a ClickUp List link here"
        classNames={{ ...inputClasses, error: '!text-danger' }}
        value={value}
        onChange={(event) => {
          setValue(event.currentTarget.value)
          setError(null)
        }}
        error={parsed.error || error}
      />
      {!value.trim() && (
        <Text size="xs" className="!text-foreground-secondary">
          Paste a List link above to enable Add list.
        </Text>
      )}
      <Group>
        <Button
          type="submit"
          className={buttonClass}
          loading={busy}
          disabled={busy || !parsed.ids.length || Boolean(parsed.error)}
        >
          Add list
        </Button>
      </Group>
    </Stack>
  )
}
