import { Button, Group, Modal, Stack } from '@mantine/core'
import { useState } from 'react'
import { GitHubProjectSettings } from './GitHubProjectSettings'
import { buttonClass, secondaryClass } from '../../components/controlClasses'

interface GitHubSetupProps {
  projectId: string
  onClose: () => void
}

function GitHubSetupDialog({ projectId, onClose }: GitHubSetupProps): React.JSX.Element {
  return (
    <Modal
      opened
      title="Set up pull requests"
      padding="lg"
      closeButtonProps={{ 'aria-label': 'Close GitHub setup' }}
      onClose={onClose}
      size="lg"
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: '!text-foreground'
      }}
    >
      <Stack gap="md">
        <GitHubProjectSettings projectId={projectId} onConfigured={onClose} />
        <Group justify="flex-end" className="border-t border-foreground-secondary/20 pt-4">
          <Button className={secondaryClass} onClick={onClose}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

export function GitHubSetup({ projectId, onClose }: GitHubSetupProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const close = (): void => {
    setOpened(false)
    onClose()
  }
  return (
    <>
      <Button className={buttonClass} onClick={() => setOpened(true)}>
        Set up pull requests
      </Button>
      {opened && <GitHubSetupDialog projectId={projectId} onClose={close} />}
    </>
  )
}
