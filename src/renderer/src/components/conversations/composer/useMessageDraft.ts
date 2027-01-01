import type { Editor } from '@tiptap/react'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { hasText } from '../../../utils/hasText'
import { TabContext, type TabGuard } from '../../workbench/tabContext'
import type { SharedDraft } from '../../workbench/SharedDraft'
import { sharedDraft } from '../../workbench/useSharedDraft'
import { MessageEditor } from './MessageEditor'
import type { DraftShapeStore } from './sendButtonGuard'
import { messageTextField, SharedMessage } from './SharedMessage'
import { TabMessage } from './TabMessage'
import type { TakenMessage, UnsentMessage } from './UnsentMessage'
import type { MessageAttachments } from './useMessageAttachments'

export interface MessageDraft {
  /** The draft that all views of an existing Conversation share. */
  shared: SharedDraft | null
  initialHtml: string
  /** What the Send button shows about the text. */
  shape: DraftShapeStore
  /** Shows the text in the editor, and follows changes from other views. */
  connect: (editor: Editor) => void
  /** Keeps what was typed in the editor. */
  save: () => void
  getHtml: () => string
  subscribe: UnsentMessage['subscribe']
  isSending: UnsentMessage['isSending']
  focus: () => void
  /** Removes the message from every view to send it. Null when another view sends it already. */
  take: () => Promise<TakenMessage | null>
  /** Ends what `take` began. A message that was not sent returns before anything newer. */
  finish: (returned: TakenMessage | null) => Promise<void>
}

/** Asks before closing the only view of a message that has no Conversation yet. */
function makeMessageGuard(
  { queue, items, pending, transferError }: MessageAttachments,
  message: UnsentMessage,
  editor: MessageEditor
): TabGuard {
  return {
    transferError,
    describe: () => ({ id: 'message-draft', name: '', type: 'Unsent message', changes: [] }),
    // The text and the files are already stored with the tab, unless files are still being read. A
    // close dialog holds its guard in the meantime, so this looks at the files as they are now.
    keep: () =>
      queue.getSnapshot().some(({ status }) => status !== 'ready')
        ? 'Wait for its files to be stored, or remove them.'
        : null,
    get dirty() {
      return hasText(editor.getHtml()) || pending || items.length > 0
    },
    discard: async () => {
      message.clear()
      await queue.clear()
      return null
    }
  }
}

/**
 * A shared message stays in its Conversation when a view closes. Only text that the main process
 * refused would be lost.
 */
function makeSharedGuard({ transferError }: MessageAttachments, draft: SharedDraft): TabGuard {
  return {
    transferError,
    describe: () => ({ id: 'message-draft', name: '', type: 'Unsent message', changes: [] }),
    get dirty() {
      return draft.refusedValue(messageTextField) !== undefined
    },
    discard: () => draft.dismissRefused(messageTextField)
  }
}

/** The text of the message being written, which all views of an existing Conversation share. */
export function useMessageDraft(
  files: MessageAttachments,
  conversationId: string | undefined
): MessageDraft {
  const tab = useContext(TabContext)
  const [own] = useState(() => new TabMessage(tab))
  const draft = conversationId ? sharedDraft({ kind: 'message', id: conversationId }) : null
  const shared = useMemo(() => draft && new SharedMessage(draft), [draft])
  const message = shared ?? own
  const [initialHtml] = useState(message.getHtml)
  const [editor] = useState(() => new MessageEditor(initialHtml))
  const current = useRef(message)
  useLayoutEffect(() => {
    current.current = message
    // The text moves first, so that the editor never shows an empty message in between.
    const stopMoving = own.moveTo(shared)
    const show = (): void => editor.show(message.getHtml())
    show()
    const unsubscribe = message.subscribe(show)
    return () => {
      message.settle()
      unsubscribe()
      stopMoving?.()
    }
  }, [message, own, shared, editor])
  useEffect(
    () =>
      tab?.registerGuard(
        'message-draft',
        draft ? makeSharedGuard(files, draft) : makeMessageGuard(files, own, editor)
      ),
    [tab, files, own, draft, editor]
  )
  return {
    shared: draft,
    initialHtml,
    shape: editor.shape,
    connect: (created) => {
      editor.connect(created)
      editor.show(current.current.getHtml())
    },
    save: () => {
      current.current.queueHtml(editor.read)
      editor.updateShape()
    },
    getHtml: editor.getHtml,
    subscribe: message.subscribe,
    isSending: message.isSending,
    focus: () => editor.focus(),
    take: () => message.take(files.items, files.queue),
    finish: (returned) => message.finish(returned, files.queue)
  }
}
