import { createDocument, type Editor } from '@tiptap/react'

/** Replaces only the part of the document that differs, so the cursor and selection stay in place. */
export function applyRemoteContent(editor: Editor, html: string): void {
  const { doc, tr } = editor.state
  const next = createDocument(html, editor.schema)
  const start = doc.content.findDiffStart(next.content)
  const end = doc.content.findDiffEnd(next.content)
  if (start === null || !end) return
  // Repeated text can make the two searches overlap.
  const overlap = Math.max(0, start - Math.min(end.a, end.b))
  tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap))
  if (!tr.doc.eq(next)) {
    editor.commands.setContent(html, { emitUpdate: false })
    return
  }
  editor.view.dispatch(tr.setMeta('preventUpdate', true).setMeta('addToHistory', false))
}
