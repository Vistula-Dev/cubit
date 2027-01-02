import { Button, Group, Modal, Stack, Text, type ModalProps } from '@mantine/core'
import type { ReactNode } from 'react'
import { buttonClass } from './controlClasses'

export interface DialogFrameProps {
  title: string
  onClose: () => void
  locked?: boolean
  returnFocus?: boolean
  size?: ModalProps['size']
  children: ReactNode
}

/** Shared modal frame for confirmation dialogs. */
export function DialogFrame({
  title,
  onClose,
  locked = false,
  returnFocus = true,
  size,
  children
}: DialogFrameProps): React.JSX.Element {
  return (
    <Modal
      opened
      onClose={() => {
        if (!locked) onClose()
      }}
      title={title}
      centered
      size={size}
      closeOnEscape={!locked}
      closeOnClickOutside={!locked}
      withCloseButton={!locked}
      returnFocus={returnFocus}
      styles={{
        content: { backgroundColor: 'var(--color-background)' },
        header: { backgroundColor: 'var(--color-background)', color: 'var(--color-foreground)' },
        close: { color: 'var(--color-foreground)' }
      }}
    >
      {children}
    </Modal>
  )
}

interface ConfirmationContentProps {
  text: string
  confirmLabel: string
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
  /** A choice that belongs to the action. */
  children?: ReactNode
}

export function ConfirmationContent({
  text,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel,
  children
}: ConfirmationContentProps): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text>{text}</Text>
      {children}
      <Group>
        <Button
          className={destructive ? '!bg-danger !text-on-accent hover:!bg-danger' : buttonClass}
          onClick={onConfirm}
          type="button"
        >
          {confirmLabel}
        </Button>
        <Button
          className="!text-foreground-secondary"
          onClick={onCancel}
          type="button"
          variant="outline"
        >
          Cancel
        </Button>
      </Group>
    </Stack>
  )
}

/** Asks before an action the user may not want. The caller closes it. */
export function ConfirmationModal({
  title,
  ...content
}: ConfirmationContentProps & { title: string }): React.JSX.Element {
  return (
    <DialogFrame title={title} onClose={content.onCancel}>
      <ConfirmationContent {...content} />
    </DialogFrame>
  )
}
