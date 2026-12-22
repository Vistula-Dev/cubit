import { Button, Group, Text } from '@mantine/core'

interface StartStageActionsProps {
  label: string
  busy: boolean
  valid: boolean
  error: string | null
  onClose: () => void
  onConfirm: () => void
}

/** The error and buttons that end every dialog starting a workflow stage. */
export function StartStageActions({
  label,
  busy,
  valid,
  error,
  onClose,
  onConfirm
}: StartStageActionsProps): React.JSX.Element {
  return (
    <>
      {error && (
        <Text role="alert" className="text-danger">
          {error}
        </Text>
      )}
      <Group justify="flex-end">
        <Button
          className="!bg-background-secondary !text-foreground"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button
          className="!bg-foreground !text-background"
          loading={busy}
          disabled={busy || !valid}
          onClick={onConfirm}
        >
          {label}
        </Button>
      </Group>
    </>
  )
}
