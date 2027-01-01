import type { Editor } from '@tiptap/react'
import { hasText } from '../../../utils/hasText'
import { applyRemoteContent } from '../../richTextEditor/applyRemoteContent'
import { hasSeveralLines } from '../../richTextEditor/editorEvents'
import { isEditorBlank } from '../../richTextEditor/useDescriptionEditor'
import { DraftShapeStore } from './sendButtonGuard'

/** The editor of this view, kept in step with the text of the message. */
export class MessageEditor {
  readonly shape: DraftShapeStore
  private editor: Editor | null = null
  /** The text that the editor and the message had in common last. */
  private known: string

  constructor(initialHtml: string) {
    this.known = initialHtml
    this.shape = new DraftShapeStore({ hasText: hasText(initialHtml), severalLines: false })
  }

  connect(editor: Editor): void {
    this.editor = editor
    this.updateShape()
  }

  getHtml = (): string => {
    if (!this.editor) return this.known
    const html = this.editor.getHTML()
    return html === '<p></p>' ? '' : html
  }

  /** Hands what was typed to the message. */
  read = (): string => (this.known = this.getHtml())

  /** Applies a change from elsewhere. Cursor, selection and focus stay. */
  show(html: string): void {
    if (html === this.known || !this.editor || this.editor.isDestroyed) return
    this.known = html
    applyRemoteContent(this.editor, html)
    this.updateShape()
  }

  focus(): void {
    this.editor?.commands.focus()
  }

  updateShape(): void {
    if (this.editor)
      this.shape.set({
        hasText: !isEditorBlank(this.editor),
        severalLines: hasSeveralLines(this.editor)
      })
  }
}
