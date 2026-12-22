import { Button } from '@mantine/core'
import { useState } from 'react'
import { ConfirmationContent, ConfirmationModal } from './ConfirmationModal'

interface DeleteConfirmationControlProps {
  confirmLabel?: string
  confirmationText: string
  label: string
  onDelete: () => void
  modal?: boolean
}

export function DeleteConfirmationControl({
  confirmLabel = 'Confirm Delete',
  confirmationText,
  label,
  onDelete,
  modal = false
}: DeleteConfirmationControlProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  const confirmation = {
    text: confirmationText,
    confirmLabel,
    destructive: true,
    onConfirm: onDelete,
    onCancel: () => setConfirming(false)
  }
  if (confirming && !modal) return <ConfirmationContent {...confirmation} />
  return (
    <>
      <Button
        className="self-start !bg-danger !text-foreground hover:!bg-danger"
        onClick={() => setConfirming(true)}
        type="button"
      >
        {label}
      </Button>
      {confirming && <ConfirmationModal title={label} {...confirmation} />}
    </>
  )
}
