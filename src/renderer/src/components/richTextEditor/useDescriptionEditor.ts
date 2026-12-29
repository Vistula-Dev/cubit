import { useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { hasText } from '../../utils/hasText'
import { registerRichEditor } from '../workbench/useWorkbenchEditing'
import { handleSendKey, loadMarkdownPaste, pasteMarkdown } from './editorEvents'
import { handleMarkdownTextInput } from './MarkdownTextInput'
import { SkillMention } from './SkillMention'
import type { SkillContext } from './useConversationSkills'

export interface DescriptionEditorHandle {
  getHTML: () => string
  isEmpty: () => boolean
  clear: () => void
  /** Puts content before what was written, without moving the cursor. */
  prepend: (html: string) => void
}

export interface DescriptionEditorOptions {
  editorRef?: Ref<DescriptionEditorHandle>
  autoFocus?: boolean
  onAutoFocused?: () => void
  description: string
  onDescriptionChange?: (description: string) => void
  onDocumentChange?: (editor: Editor) => void
  label?: string
  placeholder?: string
  onSendShortcut?: () => void
  parseMarkdownPaste?: boolean
  skillContext?: SkillContext
}

/** Whether a ProseMirror document has no visible text or inline atom content (such as skill mentions). */
export function isEditorBlank(editor: Editor): boolean {
  let blank = true
  editor.state.doc.descendants((node) => {
    if (!blank) return false
    if (node.isText && node.text && /\S/.test(node.text)) {
      blank = false
      return false
    }
    if (node.isInline && node.isAtom && !node.isText) {
      blank = false
      return false
    }
    return true
  })
  return blank
}

/** The editor of one description, kept in step with the text its owner holds. */
export function useDescriptionEditor({
  editorRef,
  autoFocus = false,
  onAutoFocused,
  description,
  onDescriptionChange,
  onDocumentChange,
  label,
  placeholder,
  onSendShortcut,
  parseMarkdownPaste = false,
  skillContext
}: DescriptionEditorOptions): Editor | null {
  const editorContent = useRef(description)
  const sendShortcut = useRef(onSendShortcut)
  useEffect(() => {
    sendShortcut.current = onSendShortcut
  }, [onSendShortcut])
  const editor: Editor | null = useEditor({
    content: description,
    editorProps: {
      attributes: {
        class: 'min-h-24 cursor-text outline-none',
        role: 'textbox',
        spellcheck: 'true',
        autocorrect: 'off',
        ...(label ? { 'aria-label': label } : {}),
        ...(placeholder ? { 'aria-placeholder': placeholder } : {})
      },
      handleTextInput: handleMarkdownTextInput,
      handleKeyDown: (_view, event) =>
        !!sendShortcut.current && handleSendKey(editor, event, sendShortcut.current),
      handlePaste: (_view, event) =>
        parseMarkdownPaste && pasteMarkdown(editor, event.clipboardData)
    },
    extensions: [
      StarterKit.configure({
        code: { HTMLAttributes: { spellcheck: 'false' } },
        codeBlock: { HTMLAttributes: { spellcheck: 'false' } }
      }),
      ...(skillContext ? [SkillMention] : [])
    ],
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      if (onDocumentChange) onDocumentChange(editor)
      else {
        editorContent.current = editor.getHTML()
        onDescriptionChange?.(editorContent.current)
      }
    },
    shouldRerenderOnTransaction: false
  })

  useEffect(() => {
    if (parseMarkdownPaste) void loadMarkdownPaste()
  }, [parseMarkdownPaste])

  useEffect(() => {
    if (!autoFocus || !editor || editor.isDestroyed) return
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      editor.commands.focus('end')
      onAutoFocused?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [autoFocus, editor, onAutoFocused])

  useEffect(() => (editor ? registerRichEditor(editor) : undefined), [editor])

  useImperativeHandle(
    editorRef,
    () => ({
      getHTML: () => editor?.getHTML() ?? editorContent.current,
      isEmpty: () => (editor ? isEditorBlank(editor) : !hasText(editorContent.current)),
      clear: () => {
        editor?.commands.clearContent()
      },
      prepend: (html) => {
        if (editor?.isEmpty) editor.commands.setContent(html, { emitUpdate: true })
        else editor?.commands.insertContentAt(0, html, { updateSelection: false })
      }
    }),
    [editor]
  )

  useEffect(() => {
    if (editor && description !== editorContent.current) {
      editor.commands.setContent(description, { emitUpdate: false })
      editorContent.current = description
    }
  }, [description, editor])

  return editor
}
