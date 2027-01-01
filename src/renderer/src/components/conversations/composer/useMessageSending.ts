import { useRef, useState } from 'react'
import type { ConversationPermission, SendRefusal } from '../../../../../shared/conversations'
import type { Preferences } from '../../../../../shared/settings'
import { convertComposerHtml } from '../../../utils/convertHtmlToMarkdown'
import { useTabGuard } from '../../workbench/tabContext'
import type { ReportError, SendMessage } from '../useConversation'
import type { BranchAnswers } from './SendRefusal'
import type { MessageAttachments } from './useMessageAttachments'
import type { MessageBranch } from './useMessageBranch'
import type { MessageDraft } from './useMessageDraft'

type BranchOptions = Pick<
  Parameters<SendMessage>[1],
  'branch' | 'checkoutBranch' | 'confirmUnownedBranch'
>

export interface MessageSending {
  sending: boolean
  /** Why the message is still here, although nothing is wrong with it. */
  refusal: SendRefusal | null
  /** The answers to a refusal that asks which branch to use. */
  answers: BranchAnswers
  /** `opposite` steers instead of queueing, or the other way round, for this message only. */
  send: (opposite?: boolean) => Promise<void>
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
  const [refusal, setRefusal] = useState<SendRefusal | null>(null)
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

  const submit = async (steer: boolean, answered?: BranchOptions): Promise<void> => {
    if (unavailable || files.pending || inFlight.current) return
    inFlight.current = true
    setSending(true)
    setRefusal(null)
    return await (async () => {
      const { markdown: prompt, context } = await convertComposerHtml(draft.getHtml())
      if (!prompt.trim() && !files.items.length && !context.length) return
      // A steered message stays on the branch of the running Turn.
      if (unowned && !answered && !(active && steer))
        return setRefusal({
          kind: 'confirmBranch',
          moved: false,
          currentBranch: git?.context?.currentBranch ?? '',
          branch: unowned,
          canContinue: false
        })
      const restoreText = draft.take()
      draft.focus()
      const taken = await files.queue.take(files.items)
      const restore = (): void => {
        restoreText()
        files.queue.restore(taken.items)
      }
      if (!taken.complete) {
        restore()
        return onError(
          'Another view just sent or removed a file of this message. Check the message, then send it again.'
        )
      }
      const options = answered ?? {
        branch: git?.branch ?? undefined,
        checkoutBranch: git?.context?.currentBranch,
        confirmUnownedBranch: !!unowned
      }
      const failure = await onSend(prompt.trim() || 'Please inspect the attached files.', {
        steer,
        permission,
        ...options,
        attachments: taken.items.flatMap(({ attachment }) => attachment ?? []),
        ...(context.length ? { context } : {})
      })
      if (!failure) return draft.focus()
      restore()
      if (failure.refusal) return setRefusal(failure.refusal)
      // A Turn that did not start can have left its branch again, which the user still wants.
      if (options.branch && options.branch !== options.checkoutBranch) git?.select(options.branch)
      git?.reload()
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
  const answer = (choice: 'continue' | 'switch'): void => {
    if (refusal?.kind !== 'confirmBranch') return
    const { currentBranch, branch } = refusal
    if (choice === 'continue') {
      git?.select(currentBranch || null)
      git?.reload()
    }
    void submit(false, {
      branch: (choice === 'continue' ? currentBranch : branch) || undefined,
      checkoutBranch: currentBranch,
      confirmUnownedBranch: true
    })
  }
  return {
    sending,
    refusal,
    answers: {
      onContinue: () => answer('continue'),
      onSwitch: () => answer('switch'),
      onCancel: () => setRefusal(null)
    },
    send: (opposite = false) => submit((whileActive === 'steer') !== opposite),
    attach
  }
}
