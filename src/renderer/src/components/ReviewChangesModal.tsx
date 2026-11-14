import { CaretDownIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { Button, Group, Menu, Modal, Stack, Text, Textarea } from '@mantine/core'
import { useOpenConversation } from './conversationNavigationContext'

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
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const generate = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.conversations.request({
        action: 'generateReviewChanges',
        conversationId
      })
      if (!reply.ok) throw new Error(reply.error)
      if (!reply.implementationChangePrompt) throw new Error('No change prompt was generated.')
      setPrompt(reply.implementationChangePrompt)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prompt generation failed.')
    } finally {
      setBusy(false)
    }
  }, [conversationId])
  useEffect(() => {
    const timer = setTimeout(() => void generate(), 0)
    return () => clearTimeout(timer)
  }, [generate])
  const send = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.conversations.request({
        action: 'applyReviewChanges',
        conversationId,
        prompt
      })
      if (!reply.ok) throw new Error(reply.error)
      if (!reply.conversation) throw new Error('Implementation conversation is unavailable.')
      onClose()
      openConversation(reply.conversation)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Changes could not be sent.')
    } finally {
      setBusy(false)
    }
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
        className="!bg-foreground !text-background"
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
  conversationId: string
  disabled: boolean
  hasChanges: boolean
  onRetry: () => void
}

export function ReviewOptions({
  conversationId,
  disabled,
  hasChanges,
  onRetry
}: ReviewOptionsProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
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
          <Menu.Item className="!text-foreground hover:!bg-foreground/10" onClick={onRetry}>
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
      {opened && (
        <ReviewChangesModal conversationId={conversationId} onClose={() => setOpened(false)} />
      )}
    </>
  )
}
