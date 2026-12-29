import { CaretDownIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { Button, Menu, Modal, Stack, Text } from '@mantine/core'
import type { Conversation } from '../../../../../shared/conversations'
import { RetrySummary } from './RetrySummary'

export { ChangeRequestDialog } from './ChangeRequestDialog'

interface ReviewOptionsProps {
  conversation: Conversation
  disabled: boolean
  modelBlocked: boolean
  canRequestChanges: boolean
  onRetry: (expectedTurnId: string | null) => Promise<unknown>
}

function RetryReviewDialog({
  conversation,
  disabled,
  modelBlocked,
  onRetry,
  onClose
}: Pick<ReviewOptionsProps, 'conversation' | 'disabled' | 'modelBlocked' | 'onRetry'> & {
  onClose: () => void
}): React.JSX.Element {
  return (
    <Modal
      opened
      size="lg"
      title="Re-run review"
      onClose={onClose}
      styles={{ close: { color: 'var(--color-foreground)' } }}
    >
      <RetrySummary
        conversation={conversation}
        mode="resume"
        actionLabel="Re-run review"
        disabled={disabled}
        modelBlocked={modelBlocked}
        onCancel={onClose}
        onRun={async (expectedTurnId) => {
          const result = await onRetry(expectedTurnId)
          if (result) onClose()
        }}
      />
    </Modal>
  )
}

export function ReviewOptions(props: ReviewOptionsProps): React.JSX.Element {
  const { disabled, canRequestChanges } = props
  const [retryOpened, setRetryOpened] = useState(false)
  return (
    <>
      <Menu position="top-start">
        <Menu.Target>
          <Button
            radius="xl"
            className="!bg-background-secondary !px-3 !text-sm !text-foreground disabled:!opacity-50"
            disabled={disabled}
            rightSection={<CaretDownIcon aria-hidden size={14} />}
          >
            Review options
          </Button>
        </Menu.Target>
        <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary">
          <Menu.Item
            className="!text-foreground hover:!bg-foreground/10"
            onClick={() => setRetryOpened(true)}
          >
            Re-run review
          </Menu.Item>
          {!canRequestChanges && (
            <Menu.Item disabled className="!text-foreground-secondary">
              <Stack gap={2}>
                <Text size="sm" className="!text-foreground-secondary">
                  Request changes…
                </Text>
                <Text size="xs" className="!text-foreground-secondary">
                  Reviewer found no required changes
                </Text>
              </Stack>
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
      {retryOpened && <RetryReviewDialog {...props} onClose={() => setRetryOpened(false)} />}
    </>
  )
}
