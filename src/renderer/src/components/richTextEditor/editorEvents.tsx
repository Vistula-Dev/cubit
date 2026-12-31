import type { Editor } from '@tiptap/react'
import type { Preferences } from '../../../../shared/settings'
import { isMac } from '../../utils/platform'
import { isComposingEvent } from '../workbench/keybindings/keybindings'
import { openContextChipEvent } from './ContextChip'

const markdownSyntax =
  /(^\s{0,3}(?:#{1,6} |[-*+] |\d+[.)] |> |```|~~~|\|.+\|)|\*\*|__|~~|\[[^\]]+\]\([^)]+\))/m

/** Shift+Enter in a list does what Enter does elsewhere, as Enter may send the text. */
function continueList(editor: Editor): boolean {
  if (!editor.isActive('listItem')) return false
  return editor.state.selection.$from.parent.content.size
    ? editor.commands.splitListItem('listItem')
    : editor.commands.liftListItem('listItem')
}

function openSelectedContextChip(editor: Editor | null): boolean {
  if (!editor) return false
  const selection = editor.state.selection as { from: number; node?: { type: { name: string } } }
  if (selection.node?.type.name !== 'contextChip') return false
  const dom = editor.view.nodeDOM(selection.from)
  const target =
    dom instanceof HTMLElement
      ? dom.matches('[data-context-chip-node]')
        ? dom
        : dom.querySelector<HTMLElement>('[data-context-chip-node]')
      : null
  target?.dispatchEvent(new CustomEvent(openContextChipEvent))
  return true
}

/** Sends the text in the way that the user did not choose as the default. */
export const oppositeSendShortcut = 'Ctrl+Shift+Enter'

function isOppositeSend({ shiftKey, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean {
  return shiftKey && (ctrlKey || metaKey) && !altKey
}

/** Whether the text has more than one line, however wide the editor is. */
export function hasSeveralLines(editor: Editor): boolean {
  const { doc } = editor.state
  const { lastChild } = doc
  const previous = doc.maybeChild(doc.childCount - 2)
  // The editor itself keeps an empty paragraph after a last block of another kind.
  const added =
    lastChild?.type.name === 'paragraph' &&
    !lastChild.content.size &&
    !!previous &&
    previous.type !== lastChild.type
  let lines = added ? -1 : 0
  doc.descendants((node) => {
    if (
      node.isTextblock ||
      (node.isBlock && node.isLeaf) ||
      node.type.name === 'hardBreak' ||
      node.text?.includes('\n')
    )
      lines++
    return true
  })
  return lines > 1
}

/** The key that sends a text of one or several lines. */
export function sendShortcutFor(
  sendWith: Preferences['conversation.sendWith'],
  severalLines: boolean
): 'Enter' | 'Ctrl+Enter' {
  return sendWith === 'ctrl-enter' || (sendWith === 'multiline-ctrl-enter' && severalLines)
    ? 'Ctrl+Enter'
    : 'Enter'
}

/** Sends the text on the chosen key. Answers whether the key was used. */
export function handleSendKey(
  editor: Editor | null,
  event: KeyboardEvent,
  sendWith: Preferences['conversation.sendWith'],
  send: (opposite: boolean) => void
): boolean {
  if (event.key !== 'Enter' || isComposingEvent(event)) return false
  if (isOppositeSend(event)) {
    event.preventDefault()
    send(true)
    return true
  }
  const [modifier, otherModifier] = isMac
    ? [event.metaKey, event.ctrlKey]
    : [event.ctrlKey, event.metaKey]
  if (event.altKey || otherModifier || (modifier && sendWith === 'enter')) return false
  if (event.shiftKey) {
    const handled = !!editor && continueList(editor)
    if (handled) event.preventDefault()
    return handled
  }
  if (event.target instanceof Element && event.target.closest('[data-context-chip-node]'))
    return false
  if (!modifier) {
    if (openSelectedContextChip(editor)) {
      event.preventDefault()
      return true
    }
    // The editor itself adds the line, and continues lists and code blocks.
    if (sendShortcutFor(sendWith, !!editor && hasSeveralLines(editor)) !== 'Enter') return false
  }
  event.preventDefault()
  send(false)
  return true
}

let markdownToHtml: ((markdown: string) => string) | null = null

/** Loads the converter ahead of a paste, which must be inserted before the next key press. */
export async function loadMarkdownPaste(): Promise<void> {
  try {
    ;({ markdownToHtml } = await import('./markdownToHtml'))
  } catch {
    // Pastes stay plain text.
  }
}

/** Inserts pasted Markdown as formatted text. Answers whether the paste was used. */
export function pasteMarkdown(editor: Editor | null, clipboard: DataTransfer | null): boolean {
  if (clipboard?.files.length) return false
  const value = clipboard?.getData('text/plain')
  if (!value || !markdownSyntax.test(value)) return false
  // Until the converter has loaded, the editor pastes the plain text itself.
  if (!editor || !markdownToHtml) return false
  return editor.commands.insertContent(markdownToHtml(value))
}
