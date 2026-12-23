import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { buttonClass } from './controlClasses'

interface ConfirmationContentProps {
  text: string
  confirmLabel: string
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmationContent({
  text,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel
}: ConfirmationContentProps): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text>{text}</Text>
      <Group>
        <Button
          className={destructive ? '!bg-danger !text-foreground hover:!bg-danger' : buttonClass}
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
    <Modal
      opened
      onClose={content.onCancel}
      title={title}
      centered
      styles={{
        content: { backgroundColor: 'var(--color-background)' },
        header: { backgroundColor: 'var(--color-background)', color: 'var(--color-foreground)' },
        close: { color: 'var(--color-foreground)' }
      }}
    >
      <ConfirmationContent {...content} />
    </Modal>
  )
}
