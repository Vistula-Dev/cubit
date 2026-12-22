import { Button, Modal, Stack, Text } from '@mantine/core'
import type { ReactNode } from 'react'
import type { GitHubPreview } from '../../../../shared/integrations/github/contracts'
import { useGitHubResource } from './useGitHub'
import { buttonClass } from '../../components/controlClasses'

export interface GitHubPublicationModalProps {
  projectId: string
  workItemId: string
  onClose: () => void
  onPublished: () => void
  skipReview?: true
}

export function GitHubActionModal({
  projectId,
  workItemId,
  onClose,
  title,
  skipReview,
  children
}: GitHubPublicationModalProps & {
  title: string
  children: (preview: GitHubPreview) => ReactNode
}): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({
    action: 'preview',
    projectId,
    workItemId,
    ...(skipReview ? { skipReview } : {})
  })
  return (
    <Modal
      opened
      onClose={onClose}
      title={title}
      size="lg"
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: '!text-foreground'
      }}
    >
      {!reply ? (
        <Text>Checking accepted changes...</Text>
      ) : !reply.ok ? (
        <Stack gap="xs">
          <Text role="alert">{reply.error}</Text>
          <Button className={buttonClass} onClick={() => void refresh()}>
            Check again
          </Button>
        </Stack>
      ) : (
        children(reply.preview)
      )}
    </Modal>
  )
}
