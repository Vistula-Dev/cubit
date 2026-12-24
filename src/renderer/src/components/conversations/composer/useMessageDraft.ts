import { useContext, useRef, useState, type RefObject } from 'react'
import { hasText } from '../../../utils/hasText'
import type { DescriptionEditorHandle } from '../../richTextEditor/useDescriptionEditor'
import { TabContext, useTabGuard } from '../../workbench/tabContext'
import type { MessageAttachments } from './useMessageAttachments'

export interface MessageDraft {
  editor: RefObject<DescriptionEditorHandle | null>
  initialHtml: string
  getHtml: () => string
  save: (html: string) => void
  /** Empties the message after it was sent or discarded. */
  clear: () => void
  /** Empties the message to send it. The returned function puts it back before any newer text. */
  take: () => () => void
}

/** The text of the message being written, kept with its tab and guarded against being lost. */
export function useMessageDraft({ items, queue, restore }: MessageAttachments): MessageDraft {
  const tab = useContext(TabContext)
  const [initialHtml] = useState(() => tab?.getDraft() ?? '')
  const editor = useRef<DescriptionEditorHandle>(null)
  const getHtml = (): string => editor.current?.getHTML() ?? initialHtml
  const clear = (): void => {
    editor.current?.clear()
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
  useTabGuard('message-draft', {
    transferError: items.some(({ attachment }) => !attachment)
      ? 'Wait for attachments to finish reading, or remove failed attachments before opening a floating window.'
      : undefined,
    get dirty() {
      return hasText(getHtml()) || !!items.length
    },
    discard: clear
  })
  return { editor, initialHtml, getHtml, save: (html) => tab?.setDraft(html), clear, take }
}
