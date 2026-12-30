import { useRef, useState } from 'react'
import type { ConversationPermission } from '../../../../../shared/conversations'
import type { Preferences } from '../../../../../shared/settings'
import { convertComposerHtml } from '../../../utils/convertHtmlToMarkdown'
import { useTabGuard } from '../../workbench/tabContext'
import type { ReportError, SendMessage } from '../useConversation'
import type { MessageAttachments } from './useMessageAttachments'
import type { MessageBranch } from './useMessageBranch'
import type { MessageDraft } from './useMessageDraft'

export interface MessageSending {
  sending: boolean
  /** The branch the user must agree to before the message is sent. */
  confirming: string | null
  /** `opposite` steers instead of queueing, or the other way round, for this message only. */
  send: (opposite?: boolean) => Promise<void>
  confirm: () => Promise<void>
  cancel: () => void
  attach: (files: Iterable<File>) => void
}

/** Sends the message being written, or says why it could not be sent. */
export function useMessageSending({
  unavailable,
  active,
  whileActive,
  draft,
  files,
  git,
  permission,
  onSend,
  onError
}: {
  /** The Conversation does not accept a message now. */
  unavailable: boolean
  /** A Turn is running, so that the message steers it or waits for its end. */
  active: boolean
  whileActive: Preferences['conversation.whileActive']
  draft: MessageDraft
  files: MessageAttachments
  git: MessageBranch | null
  permission: ConversationPermission
  /** Reports its own failures, so only the failures before it are reported here. */
  onSend: SendMessage
  onError: ReportError
}): MessageSending {
  // A second shortcut press can arrive before the sending state is drawn.
  const inFlight = useRef(false)
  const [sending, setSending] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const unowned = git?.unowned ?? null

  // Closing the tab now would lose the message if it cannot be sent.
  useTabGuard('message-sending', {
    dirty: sending,
    describe: () => ({
      id: 'message-sending',
      name: '',
      type: 'Message being sent',
      changes: [],
      discardNote: 'Closing its tab loses the message if it cannot be sent.'
    }),
    transferError: sending
      ? 'Wait for the agent to start before opening a floating window.'
      : undefined,
    discard: () => {}
  })

  const submit = async (confirmedBranch: string | null, steer: boolean): Promise<void> => {
    if (unavailable || files.pending || inFlight.current) return
    inFlight.current = true
    setSending(true)
    return await (async () => {
      const { markdown: prompt, context } = await convertComposerHtml(draft.getHtml())
      if (!prompt.trim() && !files.ready.length && !context.length) return
      // A steered message stays on the branch of the running Turn.
      if (unowned && unowned !== confirmedBranch && !(active && steer))
        return setConfirming(unowned)
      const attachments = files.ready
      const restore = draft.take()
      draft.focus()
      const failure = await onSend(prompt.trim() || 'Please inspect the attached files.', {
        steer,
        permission,
        branch: git?.branch ?? undefined,
        confirmUnownedBranch: !!unowned,
        attachments,
        ...(context.length ? { context } : {})
      })
      if (failure) restore()
      else draft.focus()
    })()
      .catch((cause) => {
        onError(cause instanceof Error ? cause.message : 'Message could not be sent.')
      })
      .finally(() => {
        inFlight.current = false
        setSending(false)
      })
  }
  const attach = (added: Iterable<File>): void => {
    if (unavailable || inFlight.current) return
    try {
      files.queue.add(Array.from(added), files.policy)
      onError(null)
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not attach file.')
    }
  }
  return {
    sending,
    confirming,
    send: (opposite = false) => submit(null, (whileActive === 'steer') !== opposite),
    confirm: () => {
      setConfirming(null)
      return submit(confirming, false)
    },
    cancel: () => setConfirming(null),
    attach
  }
}
