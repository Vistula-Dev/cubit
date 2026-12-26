import { useContext, useEffect, useRef, useState, type RefObject } from 'react'
import { hasText } from '../../../utils/hasText'
import type { DescriptionEditorHandle } from '../../richTextEditor/useDescriptionEditor'
import { TabContext, type TabGuard } from '../../workbench/tabContext'
import type { MessageAttachments } from './useMessageAttachments'

export interface MessageDraft {
  editor: RefObject<DescriptionEditorHandle | null>
  initialHtml: string
  getHtml: () => string
  isEmpty: () => boolean
  save: () => void
  /** Empties the message after it was sent or discarded. */
  clear: () => void
  /** Empties the message to send it. The returned function puts it back before any newer text. */
  take: () => () => void
}

function makeMessageGuard(
  transferError: string | undefined,
  hasFiles: boolean,
  editor: RefObject<DescriptionEditorHandle | null>,
  initialHtml: string,
  queue: MessageAttachments['queue']
): TabGuard {
  return {
    transferError,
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
  const getHtml = (): string => editor.current?.getHTML() ?? initialHtml
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const save = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      tab?.setDraft(getHtml())
    }, 250)
  }
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current)
        tab?.setDraft(editor.current?.getHTML() ?? initialHtml)
      }
    },
    [tab, initialHtml]
  )
  const clear = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    editor.current?.clear()
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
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
        makeMessageGuard(transferError, pending || !!items.length, editor, initialHtml, queue)
      ),
    [tab, transferError, pending, items, initialHtml, queue]
  )
  return {
    editor,
    initialHtml,
    getHtml,
    isEmpty: () => editor.current?.isEmpty() ?? !hasText(initialHtml),
    save,
    clear,
    take
  }
}
