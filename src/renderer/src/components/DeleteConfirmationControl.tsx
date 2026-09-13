import { Button, Group, Stack, Text } from '@mantine/core'
import { useState } from 'react'

interface DeleteConfirmationControlProps {
  confirmationText: string
  label: string
  onDelete: () => void
}

export function DeleteConfirmationControl({
  confirmationText,
  label,
  onDelete
}: DeleteConfirmationControlProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)

  if (!confirming) {
    return (
      <Button
        className="bg-danger text-foreground hover:!bg-danger"
        onClick={() => setConfirming(true)}
        type="button"
      >
        {label}
      </Button>
    )
  }

  return (
    <Stack gap="xs">
      <Text>{confirmationText}</Text>
      <Group>
        <Button
          className="bg-danger text-foreground hover:!bg-danger"
          onClick={onDelete}
          type="button"
        >
          Confirm Delete
        </Button>
        <Button
          onClick={() => setConfirming(false)}
          style={{ color: 'var(--color-foreground-secondary)' }}
          type="button"
          variant="outline"
        >
          Cancel
        </Button>
      </Group>
    </Stack>
  )
}
