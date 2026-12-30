import { Button, Group, Stack, Text } from '@mantine/core'
import {
  conversationTitleFromPrompt,
  type Conversation,
  type ConversationTurn
} from '../../../../shared/conversations'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { ConsequenceDialog } from '../ConsequenceDialog'
import { secondaryClass } from '../controlClasses'
import type { ReportError } from './useConversation'
import { useConversationAction } from './useConversationAction'
import type { OpenGoBack } from './useGoBack'

function EffectList({
  heading,
  items,
  empty
}: {
  heading: string
  items: string[]
  empty: string
}): React.JSX.Element {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={600} className="text-foreground">
        {heading}
      </Text>
      {items.length ? (
        <ul
          aria-label={heading}
          className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-foreground"
        >
          {items.map((item, index) => (
            <li key={`${index}-${item}`} className="break-words">
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <Text size="sm" className="!text-foreground-secondary">
          {empty}
        </Text>
      )}
    </Stack>
  )
}

function messageLabel({ prompt, promptOrigin }: ConversationTurn): string {
  return promptOrigin === 'user' ? conversationTitleFromPrompt(prompt) : 'Instructions from Cubit'
}

function GoBackEffects({
  conversation,
  target,
  preview: { files, unsavedFiles, movedTurnIds, undoesDelivery }
}: OpenGoBack & { conversation: Conversation }): React.JSX.Element {
  const returned =
    'attemptId' in target
      ? conversation.earlierAttempts.find(({ id }) => id === target.attemptId)?.turns
      : undefined
  return (
    <>
      <EffectList
        heading="Files that change"
        items={files.map((file) =>
          unsavedFiles.includes(file) ? `${file} (with your unsaved edits)` : file
        )}
        empty="No files change."
      />
      <EffectList
        heading="Messages that move to Earlier attempt"
        items={conversation.turns.filter(({ id }) => movedTurnIds.includes(id)).map(messageLabel)}
        empty="No messages move."
      />
      {returned && (
        <EffectList
          heading="Messages that come back"
          items={returned.map(messageLabel)}
          empty="No messages come back."
        />
      )}
      {undoesDelivery && (
        <Text size="sm" className="text-foreground">
          This undoes accepted or pushed work. The restored files are new work and need acceptance
          and Review again.
        </Text>
      )}
    </>
  )
}

/** Shows what going back to a saved version does to the files and the messages, and does it. */
export function GoBackDialog({
  conversation,
  target,
  preview,
  onError,
  onClose
}: OpenGoBack & {
  conversation: Conversation
  onError: ReportError
  onClose: () => void
}): React.JSX.Element {
  const { version, unsavedFiles } = preview
  const returning = 'attemptId' in target
  const goBack = async (): Promise<string | null> => {
    const reply = await window.api.conversations.request({
      action: 'goBack',
      conversationId: conversation.id,
      target
    })
    if (!reply.ok) return reply.error
    if (reply.notRestored)
      return reply.output ? `${reply.notRestored}\n${reply.output}` : reply.notRestored
    // The Conversation offers to move the messages again, so the dialog has nothing left to do.
    if (reply.messagesNotMoved) onError(reply.messagesNotMoved)
    return null
  }
  return (
    <ConsequenceDialog
      title={`${returning ? 'Return' : 'Go back'} to version ${version.number}`}
      objectName={`Version ${version.number}, saved ${formatMessageTimestamp(version.savedAt)}`}
      lost={[]}
      kept={[
        ...(unsavedFiles.length ? ['Your unsaved edits, saved first as their own version'] : []),
        'Every commit on the branch',
        'Files that Git ignores'
      ]}
      confirmLabel={returning ? 'Return' : 'Go back'}
      onConfirm={goBack}
      onClose={onClose}
    >
      <GoBackEffects conversation={conversation} target={target} preview={preview} />
    </ConsequenceDialog>
  )
}

/** Offers the second half of going back after only the files were restored. */
export function UnfinishedGoBack({
  conversationId,
  restores
}: {
  conversationId: string
  restores: number
}): React.JSX.Element {
  const { busy, error, run } = useConversationAction()
  return (
    <Group role="alert" gap="xs" className="rounded-lg border border-danger/60 px-3 py-2">
      <Text size="sm" className="min-w-0 flex-1 text-foreground">
        The files are at version {restores}, but the messages were not moved. {error}
      </Text>
      <Button
        className={secondaryClass}
        loading={busy}
        onClick={() => void run({ action: 'finishGoBack', conversationId })}
        size="xs"
      >
        Try again
      </Button>
    </Group>
  )
}
