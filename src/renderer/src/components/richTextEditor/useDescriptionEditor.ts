import { useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import {
  validateContextChip,
  type ContextChip as ContextChipData
} from '../../../../shared/contextChips'
import { defaultSettings, type Preferences } from '../../../../shared/settings'
import { hasText } from '../../utils/hasText'
import { registerRichEditor } from '../workbench/useWorkbenchEditing'
import { applyRemoteContent } from './applyRemoteContent'
import { ContextChip, insertContextChipEvent } from './ContextChip'
import { handleSendKey, loadMarkdownPaste, pasteMarkdown } from './editorEvents'
import { handleMarkdownTextInput } from './MarkdownTextInput'
import { SkillMention } from './SkillMention'
import type { SkillContext } from './useConversationSkills'

export interface DescriptionEditorHandle {
  getHTML: () => string
  isEmpty: () => boolean
  clear: () => void
  focus: () => void
  /** Puts content before what was written, without moving the cursor. */
  prepend: (html: string) => void
  /** Inserts a quoted context chip at the cursor, or returns an error text when rejected. */
  insertContextChip: (chip: ContextChipData) => string | null
}

export interface DescriptionEditorOptions {
  editorRef?: Ref<DescriptionEditorHandle>
  autoFocus?: boolean
  onAutoFocused?: () => void
  description: string
  onDescriptionChange?: (description: string) => void
  onDocumentChange?: (editor: Editor) => void
  /** Receives the editor once it holds the first description. */
  onReady?: (editor: Editor) => void
  /** Whether a shared draft undoes the edits, so that the editor keeps no history of its own. */
  sharedHistory?: boolean
  label?: string
  placeholder?: string
  /** `opposite` asks for the other way to send than the default one. */
  onSendShortcut?: (opposite: boolean) => void
  /** The key that calls `onSendShortcut`. */
  sendWith?: Preferences['conversation.sendWith']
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

function insertContextChipIntoEditor(editor: Editor | null, chip: ContextChipData): string | null {
  const validation = validateContextChip(chip)
  if (!validation.ok) return validation.error
  if (!editor || editor.isDestroyed) return 'Message editor is unavailable.'
  const inserted = editor
    .chain()
    .focus()
    .insertContent({ type: 'contextChip', attrs: { chip: validation.chip } })
    .run()
  return inserted ? null : 'Could not insert quoted context.'
}

/** The editor of one description, kept in step with the text its owner holds. */
export function useDescriptionEditor({
  editorRef,
  autoFocus = false,
  onAutoFocused,
  description,
  onDescriptionChange,
  onDocumentChange,
  onReady,
  sharedHistory = false,
  label,
  placeholder,
  onSendShortcut,
  sendWith = defaultSettings['conversation.sendWith'],
  parseMarkdownPaste = false,
  skillContext
}: DescriptionEditorOptions): Editor | null {
  const editorContent = useRef(description)
  const sendShortcut = useRef({ sendWith, send: onSendShortcut })
  useEffect(() => {
    sendShortcut.current = { sendWith, send: onSendShortcut }
  }, [sendWith, onSendShortcut])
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
      handleKeyDown: (_view, event) => {
        const { sendWith, send } = sendShortcut.current
        return !!send && handleSendKey(editor, event, sendWith, send)
      },
      handlePaste: (_view, event) =>
        parseMarkdownPaste && pasteMarkdown(editor, event.clipboardData)
    },
    extensions: [
      StarterKit.configure({
        code: { HTMLAttributes: { spellcheck: 'false' } },
        codeBlock: { HTMLAttributes: { spellcheck: 'false' } },
        ...(sharedHistory ? { undoRedo: false as const } : {})
      }),
      ContextChip,
      ...(skillContext ? [SkillMention] : [])
    ],
    immediatelyRender: false,
    onCreate: ({ editor }) => onReady?.(editor),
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

  useEffect(() => {
    if (!editor) return
    const element = editor.view.dom
    const handle = (event: Event): void => {
      if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== 'object')
        return
      const detail = event.detail as { chip: ContextChipData; error?: string | null }
      detail.error = insertContextChipIntoEditor(editor, detail.chip)
    }
    element.addEventListener(insertContextChipEvent, handle)
    return () => element.removeEventListener(insertContextChipEvent, handle)
  }, [editor])

  useImperativeHandle(
    editorRef,
    () => ({
      getHTML: () => editor?.getHTML() ?? editorContent.current,
      isEmpty: () => (editor ? isEditorBlank(editor) : !hasText(editorContent.current)),
      clear: () => {
        editor?.commands.clearContent()
      },
      focus: () => {
        editor?.commands.focus()
      },
      prepend: (html) => {
        if (editor?.isEmpty) editor.commands.setContent(html, { emitUpdate: true })
        else editor?.commands.insertContentAt(0, html, { updateSelection: false })
      },
      insertContextChip: (chip) => insertContextChipIntoEditor(editor, chip)
    }),
    [editor]
  )

  useEffect(() => {
    if (editor && description !== editorContent.current) {
      applyRemoteContent(editor, description)
      editorContent.current = description
    }
  }, [description, editor])

  return editor
}
