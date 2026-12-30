import type { Editor } from '@tiptap/react'
import { openContextChipEvent } from './ContextChip'

const markdownSyntax =
  /(^\s{0,3}(?:#{1,6} |[-*+] |\d+[.)] |> |```|~~~|\|.+\|)|\*\*|__|~~|\[[^\]]+\]\([^)]+\))/m

/** Shift+Enter in a list does what Enter does elsewhere, as Enter sends the text. */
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

/** Sends the text on Enter. Answers whether the key was used. */
export function handleSendKey(
  editor: Editor | null,
  event: KeyboardEvent,
  send: (opposite: boolean) => void
): boolean {
  if (event.key !== 'Enter' || event.isComposing) return false
  if (isOppositeSend(event)) {
    event.preventDefault()
    send(true)
    return true
  }
  if (event.ctrlKey || event.altKey || event.metaKey) return false
  if (event.shiftKey) {
    const handled = !!editor && continueList(editor)
    if (handled) event.preventDefault()
    return handled
  }
  if (event.target instanceof Element && event.target.closest('[data-context-chip-node]'))
    return false
  if (openSelectedContextChip(editor)) {
    event.preventDefault()
    return true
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
