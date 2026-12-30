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
  /** Empties the message after it was sent or discarded. */
  clear: () => void
  /** Empties the message to send it. The returned function puts it back before any newer text. */
  take: () => () => void
}

function makeMessageGuard(
  latestTransferError: RefObject<string | undefined>,
  transferError: string | undefined,
  hasFiles: boolean,
  editor: RefObject<DescriptionEditorHandle | null>,
  initialHtml: string,
  queue: MessageAttachments['queue']
): TabGuard {
  return {
    transferError,
    describe: () => ({ id: 'message-draft', name: '', type: 'Unsent message', changes: [] }),
    // The text and the files are already stored with the tab, unless files are still being saved.
    keep: () =>
      latestTransferError.current ? 'Wait for its files to be stored, or remove them.' : null,
    get dirty() {
      return hasText(editor.current?.getHTML() ?? initialHtml) || hasFiles
    },
    discard: () => {
      editor.current?.clear()
      queue.clear()
    }
  }
}

/** The text of the message being written, kept with its tab and guarded against being lost. */
export function useMessageDraft({
  items,
  queue,
  pending,
  restore,
  transferError
}: MessageAttachments): MessageDraft {
  const tab = useContext(TabContext)
  const [initialHtml] = useState(() => tab?.getDraft() ?? '')
  const editor = useRef<DescriptionEditorHandle>(null)
  const latestEditor = useRef<Editor | null>(null)
  const pendingDraft = useRef(false)
  // A close dialog holds its guard while files are still being stored.
  const latestTransferError = useRef(transferError)
  useLayoutEffect(() => {
    latestTransferError.current = transferError
  }, [transferError])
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
  }
  const take = (): (() => void) => {
    const html = getHtml()
    const files = queue.getSnapshot()
    clear()
    return () => {
      if (hasText(html)) {
        if (editor.current) editor.current.prepend(html)
        else tab?.setDraft(html + tab.getDraft())
      }
      if (files.length) restore(files)
    }
  }
  useEffect(
    () =>
      tab?.registerGuard(
        'message-draft',
        makeMessageGuard(
          latestTransferError,
          transferError,
          pending || !!items.length,
          editor,
          initialHtml,
          queue
        )
      ),
    [tab, transferError, pending, items, initialHtml, queue]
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
