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
import { TabContext, type TabGuard } from '../../workbench/tabContext'
import type { MessageAttachments } from './useMessageAttachments'

export interface MessageDraft {
  editor: RefObject<DescriptionEditorHandle | null>
  initialHtml: string
  getHtml: () => string
  isEmpty: () => boolean
  save: (source?: Editor) => void
  focus: () => void
  /** Empties the text to send it. The returned function puts it back before any newer text. */
  take: () => () => void
}

function makeMessageGuard(
  { queue, items, pending, shared, transferError }: MessageAttachments,
  editor: RefObject<DescriptionEditorHandle | null>,
  initialHtml: string
): TabGuard {
  // Closing a view leaves shared files in the Conversation, where other views may show them.
  const ownsFiles = !shared && (pending || items.length > 0)
  return {
    transferError,
    describe: () => ({ id: 'message-draft', name: '', type: 'Unsent message', changes: [] }),
    // The text and the files are already stored with the tab, unless files are still being read. A
    // close dialog holds its guard in the meantime, so this looks at the files as they are now.
    keep: () =>
      !shared && queue.getSnapshot().some(({ status }) => status !== 'ready')
        ? 'Wait for its files to be stored, or remove them.'
        : null,
    get dirty() {
      return hasText(editor.current?.getHTML() ?? initialHtml) || ownsFiles
    },
    discard: async () => {
      editor.current?.clear()
      if (!shared) await queue.clear()
      return null
    }
  }
}

/** The text of the message being written, kept with its tab and guarded against being lost. */
export function useMessageDraft(files: MessageAttachments): MessageDraft {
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
  }
  const take = (): (() => void) => {
    const html = getHtml()
    clear()
    return () => {
      if (!hasText(html)) return
      if (editor.current) editor.current.prepend(html)
      else tab?.setDraft(html + tab.getDraft())
    }
  }
  useEffect(
    () => tab?.registerGuard('message-draft', makeMessageGuard(files, editor, initialHtml)),
    [tab, files, initialHtml]
  )
  return {
    editor,
    initialHtml,
    getHtml,
    isEmpty: () => editor.current?.isEmpty() ?? !hasText(initialHtml),
    save,
    focus: () => editor.current?.focus(),
    take
  }
}
