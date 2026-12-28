import { CaretDownIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { Button, Group, Menu, Modal, Stack, Text, Textarea } from '@mantine/core'
import type { Conversation } from '../../../../../shared/conversations'
import { useConversationAction } from '../useConversationAction'
import { useOpenConversation } from '../conversationNavigationContext'
import { buttonClass } from '../../controlClasses'
import { RetrySummary } from './RetrySummary'

interface ReviewChangesModalProps {
  conversationId: string
  onClose: () => void
}

function useReviewChanges(
  conversationId: string,
  onClose: () => void
): {
  prompt: string
  setPrompt: (prompt: string) => void
  busy: boolean
  error: string | null
  generate: () => Promise<void>
  send: () => Promise<void>
} {
  const openConversation = useOpenConversation()
  const [prompt, setPrompt] = useState('')
  const { busy, error, run } = useConversationAction()
  const generate = useCallback(async (): Promise<void> => {
    const reply = await run({ action: 'generateReviewChanges', conversationId })
    if (reply) setPrompt(reply.implementationChangePrompt)
  }, [conversationId, run])
  useEffect(() => {
    // Generating costs a Turn, so a mount that React repeats at once must not start two.
    const timer = setTimeout(() => void generate(), 0)
    return () => clearTimeout(timer)
  }, [generate])
  const send = async (): Promise<void> => {
    const reply = await run({ action: 'applyReviewChanges', conversationId, prompt })
    if (!reply) return
    onClose()
    openConversation(reply.conversation)
  }
  return { prompt, setPrompt, busy, error, generate, send }
}

function ReviewChangesActions({
  controls,
  onClose
}: {
  controls: ReturnType<typeof useReviewChanges>
  onClose: () => void
}): React.JSX.Element {
  return (
    <Group justify="flex-end">
      <Button
        className="!bg-background-secondary !text-foreground"
        disabled={controls.busy}
        onClick={onClose}
      >
        Cancel
      </Button>
      {controls.error && !controls.prompt && (
        <Button
          className="!bg-background-secondary !text-foreground"
          disabled={controls.busy}
          onClick={() => void controls.generate()}
        >
          Generate again
        </Button>
      )}
      <Button
        className={buttonClass}
        loading={controls.busy}
        disabled={controls.busy || !controls.prompt.trim()}
        onClick={() => void controls.send()}
      >
        Send to implementation
      </Button>
    </Group>
  )
}

function ReviewChangesEditor({
  controls,
  onClose
}: {
  controls: ReturnType<typeof useReviewChanges>
  onClose: () => void
}): React.JSX.Element {
  return (
    <Stack>
      <Text size="sm">
        Edit the change prompt, then send it to the existing implementation conversation to start
        the changes.
      </Text>
      <Textarea
        label="Implementation change prompt"
        value={controls.prompt}
        onChange={(event) => controls.setPrompt(event.currentTarget.value)}
        disabled={controls.busy}
        autosize
        minRows={8}
        maxRows={18}
        maxLength={100_000}
        classNames={{ input: '!bg-background !text-foreground !border-foreground-secondary/40' }}
      />
      {controls.error && (
        <Text role="alert" className="text-danger">
          {controls.error}
        </Text>
      )}
      <ReviewChangesActions controls={controls} onClose={onClose} />
    </Stack>
  )
}

export function ReviewChangesModal({
  conversationId,
  onClose
}: ReviewChangesModalProps): React.JSX.Element {
  const controls = useReviewChanges(conversationId, onClose)
  return (
    <Modal
      opened
      size="lg"
      title="Post-review implementation changes"
      onClose={() => {
        if (!controls.busy) onClose()
      }}
      closeOnEscape={!controls.busy}
      closeOnClickOutside={!controls.busy}
      withCloseButton={!controls.busy}
      styles={{ close: { color: 'var(--color-foreground)' } }}
    >
      <ReviewChangesEditor controls={controls} onClose={onClose} />
    </Modal>
  )
}

interface ReviewOptionsProps {
  conversation: Conversation
  disabled: boolean
  modelBlocked: boolean
  hasChanges: boolean
  onRetry: (expectedTurnId: string | null) => Promise<unknown>
}

export function ReviewOptions({
  conversation,
  disabled,
  modelBlocked,
  hasChanges,
  onRetry
}: ReviewOptionsProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const [retryOpened, setRetryOpened] = useState(false)
  return (
    <>
      <Menu position="top-start">
        <Menu.Target>
          <Button
            radius="xl"
            className="!bg-background-secondary !px-3 !text-sm !text-foreground"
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
          {hasChanges && (
            <Menu.Item
              className="!text-foreground hover:!bg-foreground/10"
              onClick={() => setOpened(true)}
            >
              Generate implementation changes
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
      {retryOpened && (
        <Modal
          opened
          size="lg"
          title="Re-run review"
          onClose={() => setRetryOpened(false)}
          styles={{ close: { color: 'var(--color-foreground)' } }}
        >
          <RetrySummary
            conversation={conversation}
            mode="resume"
            actionLabel="Re-run review"
            disabled={disabled}
            modelBlocked={modelBlocked}
            onCancel={() => setRetryOpened(false)}
            onRun={async (expectedTurnId) => {
              const result = await onRetry(expectedTurnId)
              if (result) setRetryOpened(false)
            }}
          />
        </Modal>
      )}
      {opened && (
        <ReviewChangesModal conversationId={conversation.id} onClose={() => setOpened(false)} />
      )}
    </>
  )
}
