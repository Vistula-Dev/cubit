import type { Editor } from '@tiptap/react'
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject
} from 'react'
import { hasText } from '../../../utils/hasText'
import type { DescriptionEditorHandle } from '../../richTextEditor/useDescriptionEditor'
import { TabContext, type TabControls, type TabGuard } from '../../workbench/tabContext'
import { holdsMessage } from '../../workbench/unsentMessage'
import { attachmentValueKey, messageValueKey } from '../../workbench/workbenchStorage'
import type { MessageAttachments } from './useMessageAttachments'

export interface MessageDraft {
  editor: RefObject<DescriptionEditorHandle | null>
  initialHtml: string
  getHtml: () => string
  isEmpty: () => boolean
  save: (source?: Editor) => void
  focus: () => void
  /** Empties the message after it was sent or discarded. */
  clear: () => void
  /** Empties the message to send it. The returned function puts it back before any newer text. */
  take: () => () => void
}

/** Reads the draft when asked, because a close dialog holds its guard while the draft changes. */
function makeMessageGuard(
  { transferError, queue, unkept }: Pick<MessageAttachments, 'transferError' | 'queue' | 'unkept'>,
  tab: TabControls,
  editor: RefObject<DescriptionEditorHandle | null>,
  initialHtml: string
): TabGuard {
  return {
    transferError,
    unkept,
    describe: () => ({ id: 'message-draft', name: '', type: 'Unsent message', changes: [] }),
    // The text and the stored files are already in the tab, whose view is kept.
    keep: () =>
      unkept
        .getSnapshot()
        .map(({ issue }) => issue)
        .join(' ') || null,
    get dirty() {
      return (
        queue.getSnapshot().length > 0 ||
        holdsMessage({
          [messageValueKey]: editor.current?.getHTML() ?? initialHtml,
          // Includes files that are still being restored.
          [attachmentValueKey]: tab.getValue(attachmentValueKey)
        })
      )
    },
    discard: () => {
      editor.current?.clear()
      queue.clear()
      tab.setValue(attachmentValueKey, [])
    }
  }
}

/** The text of the message being written, kept with its tab and guarded against being lost. */
export function useMessageDraft(files: MessageAttachments): MessageDraft {
  const { queue, restore, transferError, unkept } = files
  const tab = useContext(TabContext)
  const [initialHtml] = useState(() => tab?.getDraft() ?? '')
  const editor = useRef<DescriptionEditorHandle>(null)
  const latestEditor = useRef<Editor | null>(null)
  const pendingDraft = useRef(false)
  const readDraft = useCallback((): string => {
    pendingDraft.current = false
    if (latestEditor.current && !latestEditor.current.isDestroyed)
      return latestEditor.current.getHTML()
    return editor.current?.getHTML() ?? initialHtml
  }, [initialHtml])
  const getHtml = (): string => editor.current?.getHTML() ?? readDraft()
  const save = (source?: Editor): void => {
    if (source) latestEditor.current = source
    pendingDraft.current = true
    tab?.queueDraft(readDraft)
  }
  useLayoutEffect(
    () => () => {
      if (pendingDraft.current) tab?.setDraft(readDraft())
    },
    [tab, readDraft]
  )
  const clear = (): void => {
    pendingDraft.current = false
    editor.current?.clear()
    pendingDraft.current = false
    tab?.setDraft('')
    queue.clear()
    // A file that could not be restored is not in the queue, but still counts as unsent.
    tab?.setValue(attachmentValueKey, [])
  }
  const take = (): (() => void) => {
    const html = getHtml()
    const taken = queue.getSnapshot()
    clear()
    return () => {
      if (hasText(html)) {
        if (editor.current) editor.current.prepend(html)
        else tab?.setDraft(html + tab.getDraft())
      }
      if (taken.length) restore(taken)
    }
  }
  useEffect(
    () =>
      tab?.registerGuard(
        'message-draft',
        makeMessageGuard({ transferError, queue, unkept }, tab, editor, initialHtml)
      ),
    [tab, transferError, queue, unkept, initialHtml]
  )
  return {
    editor,
    initialHtml,
    getHtml,
    isEmpty: () => editor.current?.isEmpty() ?? !hasText(initialHtml),
    save,
    focus: () => editor.current?.focus(),
    clear,
    take
  }
}
