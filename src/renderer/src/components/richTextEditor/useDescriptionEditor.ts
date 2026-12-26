import { useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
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
  description: string
  onDescriptionChange: (description: string) => void
  onDocumentChange?: (editor: Editor) => void
  label?: string
  hideToolbar?: boolean
  placeholder?: string
  onSendShortcut?: () => void
  parseMarkdownPaste?: boolean
  skillContext?: SkillContext
}

/** The editor of one description, kept in step with the text its owner holds. */
export function useDescriptionEditor({
  editorRef,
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
        onDescriptionChange(editorContent.current)
      }
    },
    shouldRerenderOnTransaction: false
  })

  useEffect(() => {
    if (parseMarkdownPaste) void loadMarkdownPaste()
  }, [parseMarkdownPaste])

  useEffect(() => (editor ? registerRichEditor(editor) : undefined), [editor])

  useImperativeHandle(
    editorRef,
    () => ({
      getHTML: () => editor?.getHTML() ?? editorContent.current,
      isEmpty: () => editor?.isEmpty ?? true,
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
