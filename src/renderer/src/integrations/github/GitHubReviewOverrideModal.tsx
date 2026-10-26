import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { githubButtonClass, githubSecondaryButtonClass } from './useGitHub'

export function GitHubReviewOverrideModal({
  onClose,
  onConfirm
}: {
  onClose: () => void
  onConfirm: () => void
}): React.JSX.Element {
  return (
    <Modal
      opened
      onClose={onClose}
      title="Open PR without review?"
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: '!text-foreground'
      }}
    >
      <Stack>
        <Text role="alert">
          This implementation has been accepted, but it has no successful, prepared review. Opening
          a PR may include unresolved findings or unchecked requirements. Continue without review?
        </Text>
        <Group justify="flex-end">
          <Button className={githubSecondaryButtonClass} onClick={onClose}>
            Cancel
          </Button>
          <Button className={githubButtonClass} onClick={onConfirm}>
            Continue without review
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
