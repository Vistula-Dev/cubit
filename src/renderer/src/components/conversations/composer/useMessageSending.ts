import { useRef, useState, useSyncExternalStore } from 'react'
import type { ConversationPermission, SendRefusal } from '../../../../../shared/conversations'
import type { Preferences } from '../../../../../shared/settings'
import { convertComposerHtml } from '../../../utils/convertHtmlToMarkdown'
import { useTabGuard } from '../../workbench/tabContext'
import type { ReportError, SendMessage } from '../useConversation'
import type { BranchAnswers } from './SendRefusal'
import type { MessageAttachments } from './useMessageAttachments'
import type { MessageBranch } from './useMessageBranch'
import type { TakenMessage } from './UnsentMessage'
import type { MessageDraft } from './useMessageDraft'

type BranchOptions = Pick<
  Parameters<SendMessage>[1],
  'branch' | 'checkoutBranch' | 'confirmUnownedBranch'
>

export interface MessageSending {
  /** Whether any view is sending the message. */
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
  // Whether the message had no Conversation when it left, even if it has one now.
  const [sendingOwn, setSendingOwn] = useState(false)
  const [refusal, setRefusal] = useState<SendRefusal | null>(null)
  const sharedSending = useSyncExternalStore(draft.subscribe, draft.isSending)
  const unowned = git?.unowned ?? null

  // Closing the window now would lose the message if it cannot be sent. The main process holds back
  // a window that sends a shared message, but does not know this one.
  useTabGuard('message-sending', {
    dirty: sendingOwn,
    describe: () => ({
      id: 'message-sending',
      name: '',
      type: 'Message being sent',
      changes: [],
      discardNote: 'Closing its tab loses the message if it cannot be sent.'
    }),
    transferError: sendingOwn
      ? 'Wait for the agent to start before opening a floating window.'
      : undefined,
    discard: () => {}
  })

  /** Resolves with whether the message was sent. */
  const deliver = async (
    { html, files: taken, complete }: TakenMessage,
    steer: boolean,
    answered: BranchOptions | undefined
  ): Promise<boolean> => {
    if (!complete) {
      onError(
        'Another view just removed a file of this message. Check the message, then send it again.'
      )
      return false
    }
    const { markdown: prompt, context } = await convertComposerHtml(html)
    const options = answered ?? {
      branch: git?.branch ?? undefined,
      checkoutBranch: git?.context?.currentBranch,
      confirmUnownedBranch: !!unowned
    }
    const failure = await onSend(prompt.trim() || 'Please inspect the attached files.', {
      steer,
      permission,
      ...options,
      attachments: taken.flatMap(({ attachment }) => attachment ?? []),
      ...(context.length ? { context } : {})
    })
    if (!failure) {
      draft.focus()
      return true
    }
    if (failure.refusal) setRefusal(failure.refusal)
    else git?.reload()
    return false
  }

  const reportFailure = (cause: unknown): void =>
    onError(cause instanceof Error ? cause.message : 'Message could not be sent.')

  const takeAndDeliver = async (
    steer: boolean,
    answered: BranchOptions | undefined
  ): Promise<void> => {
    const written = await convertComposerHtml(draft.getHtml())
    if (!written.markdown.trim() && !files.items.length && !written.context.length) return
    // A steered message stays on the branch of the running Turn.
    if (unowned && !answered && !(active && steer))
      return setRefusal({
        kind: 'confirmBranch',
        moved: false,
        currentBranch: git?.context?.currentBranch ?? '',
        branch: unowned,
        canContinue: false
      })
    const taking = draft.take()
    draft.focus()
    const taken = await taking
    if (!taken) return
    const sent = await deliver(taken, steer, answered).catch((cause) => {
      reportFailure(cause)
      return false
    })
    await draft.finish(sent ? null : taken)
  }

  const submit = async (steer: boolean, answered?: BranchOptions): Promise<void> => {
    if (unavailable || files.pending || draft.isSending() || inFlight.current) return
    inFlight.current = true
    setSending(true)
    setSendingOwn(!draft.shared)
    setRefusal(null)
    await takeAndDeliver(steer, answered).catch(reportFailure)
    inFlight.current = false
    setSending(false)
    setSendingOwn(false)
  }

  const attach = (added: Iterable<File>): void => {
    if (unavailable || draft.isSending() || inFlight.current) return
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
    sending: sending || sharedSending,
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
