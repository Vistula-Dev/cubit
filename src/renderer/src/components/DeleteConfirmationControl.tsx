import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useState } from 'react'

interface DeleteConfirmationControlProps {
  confirmLabel?: string
  confirmationText: string
  label: string
  onDelete: () => void
  modal?: boolean
}

function DeleteConfirmationContent({
  confirmLabel,
  confirmationText,
  onDelete,
  onCancel
}: Pick<DeleteConfirmationControlProps, 'confirmLabel' | 'confirmationText' | 'onDelete'> & {
  onCancel: () => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text>{confirmationText}</Text>
      <Group>
        <Button
          className="!bg-danger !text-foreground hover:!bg-danger"
          onClick={onDelete}
          type="button"
        >
          {confirmLabel}
        </Button>
        <Button
          onClick={() => onCancel()}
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

function DeleteConfirmationModal({
  confirmLabel,
  confirmationText,
  label,
  onDelete
}: DeleteConfirmationControlProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <Button
        className="self-start !bg-danger !text-foreground"
        onClick={() => setConfirming(true)}
        type="button"
      >
        {label}
      </Button>
      <Modal
        opened={confirming}
        onClose={() => setConfirming(false)}
        title={label}
        centered
        styles={{
          content: { backgroundColor: 'var(--color-background)' },
          header: { backgroundColor: 'var(--color-background)', color: 'var(--color-foreground)' },
          close: { color: 'var(--color-foreground)' }
        }}
      >
        <DeleteConfirmationContent
          confirmLabel={confirmLabel}
          confirmationText={confirmationText}
          onDelete={onDelete}
          onCancel={() => setConfirming(false)}
        />
      </Modal>
    </>
  )
}

export function DeleteConfirmationControl({
  confirmLabel = 'Confirm Delete',
  confirmationText,
  label,
  onDelete,
  modal = false
}: DeleteConfirmationControlProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)

  if (modal)
    return (
      <DeleteConfirmationModal
        confirmLabel={confirmLabel}
        confirmationText={confirmationText}
        label={label}
        onDelete={onDelete}
      />
    )
  if (!confirming) {
    return (
      <Button
        className="!bg-danger !text-foreground hover:!bg-danger"
        onClick={() => setConfirming(true)}
        type="button"
      >
        {label}
      </Button>
    )
  }

  return (
    <DeleteConfirmationContent
      confirmLabel={confirmLabel}
      confirmationText={confirmationText}
      onDelete={onDelete}
      onCancel={() => setConfirming(false)}
    />
  )
}
