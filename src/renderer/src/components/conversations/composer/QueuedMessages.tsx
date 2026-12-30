import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import { ClockIcon, PaperclipIcon, PauseCircleIcon, PlayIcon, XIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { QueuedMessage } from '../../../../../shared/conversations'
import { providerNames } from '../../../../../shared/providers'
import { ConfirmationModal } from '../../ConfirmationModal'

function QueuedMessageFiles({ names }: { names: string[] }): React.JSX.Element | null {
  if (!names.length) return null
  return (
    <Group gap={6} wrap="wrap">
      {names.map((name, index) => (
        <Group
          key={`${name}-${index}`}
          gap={4}
          wrap="nowrap"
          className="rounded bg-background px-1.5 py-0.5 text-foreground-secondary"
        >
          <PaperclipIcon aria-hidden size={12} />
          <Text size="xs" truncate maw={180} title={name}>
            {name}
          </Text>
        </Group>
      ))}
    </Group>
  )
}

function queuedMessageStatus({ holdReason, holdDetail, steerRefusedBy }: QueuedMessage): string {
  if (holdReason !== null) return holdDetail ? `Held · ${holdDetail}` : 'Held'
  return steerRefusedBy
    ? `Queued. ${providerNames[steerRefusedBy]} cannot take messages while it works.`
    : 'Waiting'
}

function QueuedMessageStatus({ message }: { message: QueuedMessage }): React.JSX.Element {
  const held = message.holdReason !== null
  return (
    <Group gap={4} wrap="nowrap">
      {held ? (
        <PauseCircleIcon aria-hidden className="shrink-0 text-kanban-planning" size={14} />
      ) : (
        <ClockIcon aria-hidden className="shrink-0 text-foreground-secondary" size={14} />
      )}
      <Text
        size="xs"
        className={held ? '!text-kanban-planning' : '!text-foreground-secondary'}
        title={message.holdDetail ?? undefined}
      >
        {queuedMessageStatus(message)}
      </Text>
    </Group>
  )
}

function QueuedMessageItem({
  message,
  onRemove
}: {
  message: QueuedMessage
  onRemove: (messageId: string) => Promise<void>
}): React.JSX.Element {
  const [removing, setRemoving] = useState(false)
  const remove = (): void => {
    setRemoving(true)
    void onRemove(message.id).finally(() => setRemoving(false))
  }
  return (
    <Group
      role="listitem"
      align="flex-start"
      justify="space-between"
      gap="xs"
      wrap="nowrap"
      className="rounded-lg border border-foreground-secondary/20 bg-background px-2.5 py-2"
    >
      <Stack gap={4} className="min-w-0 flex-1">
        <Text size="sm" lineClamp={2} title={message.prompt} className="!text-foreground">
          {message.prompt}
        </Text>
        <QueuedMessageFiles names={message.attachmentNames} />
        <QueuedMessageStatus message={message} />
      </Stack>
      <Tooltip label="Remove">
        <ActionIcon
          aria-label="Remove"
          size="sm"
          variant="subtle"
          disabled={removing}
          onClick={remove}
          className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary hover:!text-foreground"
        >
          <XIcon size={14} />
        </ActionIcon>
      </Tooltip>
    </Group>
  )
}

function QueuedMessagesHeader({
  count,
  hasHeld,
  resuming,
  onResume
}: {
  count: number
  hasHeld: boolean
  resuming: boolean
  onResume: () => void
}): React.JSX.Element {
  return (
    <Group justify="space-between" align="center" mb="xs">
      <Text size="xs" fw={600} className="!text-foreground-secondary">
        Queued ({count})
      </Text>
      {hasHeld && (
        <Button
          size="compact-xs"
          leftSection={<PlayIcon aria-hidden size={12} weight="fill" />}
          disabled={resuming}
          onClick={onResume}
          className="!bg-foreground !text-background disabled:!opacity-50"
        >
          Resume queue
        </Button>
      )}
    </Group>
  )
}

function ReopenImplementationModal({
  onConfirm,
  onCancel
}: {
  onConfirm: () => void
  onCancel: () => void
}): React.JSX.Element {
  return (
    <ConfirmationModal
      title="Reopen accepted implementation"
      text="This Implementation was already accepted. Sending this queued message will reopen Implementation and move the Work Item back from Review."
      confirmLabel="Reopen and resume"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}

export function QueuedMessages({
  messages,
  onRemove,
  onResume
}: {
  messages: QueuedMessage[]
  onRemove: (messageId: string) => Promise<void>
  onResume: (confirmReopenImplementation?: boolean) => Promise<void>
}): React.JSX.Element | null {
  const [resuming, setResuming] = useState(false)
  const [confirmingReopen, setConfirmingReopen] = useState(false)
  if (!messages.length) return null

  const hasHeld = messages.some((message) => message.holdReason !== null)
  const needsReopenConfirm = messages[0]?.holdReason === 'implementationAccepted'
  const runResume = (confirmReopen: boolean): void => {
    setResuming(true)
    void onResume(confirmReopen).finally(() => setResuming(false))
  }

  return (
    <section
      aria-label="Queued messages"
      className="mb-2 rounded-xl border border-foreground-secondary/20 bg-background-secondary p-2.5"
    >
      <QueuedMessagesHeader
        count={messages.length}
        hasHeld={hasHeld}
        resuming={resuming}
        onResume={() => (needsReopenConfirm ? setConfirmingReopen(true) : runResume(false))}
      />
      <Stack role="list" gap={6} className="max-h-40 overflow-y-auto">
        {messages.map((message) => (
          <QueuedMessageItem key={message.id} message={message} onRemove={onRemove} />
        ))}
      </Stack>
      {confirmingReopen && (
        <ReopenImplementationModal
          onConfirm={() => {
            setConfirmingReopen(false)
            runResume(true)
          }}
          onCancel={() => setConfirmingReopen(false)}
        />
      )}
    </section>
  )
}
