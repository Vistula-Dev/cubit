import type { Editor } from '@tiptap/react'

const markdownSyntax =
  /(^\s{0,3}(?:#{1,6} |[-*+] |\d+[.)] |> |```|~~~|\|.+\|)|\*\*|__|~~|\[[^\]]+\]\([^)]+\))/m

/** Shift+Enter in a list does what Enter does elsewhere, as Enter sends the text. */
function continueList(editor: Editor): boolean {
  if (!editor.isActive('listItem')) return false
  return editor.state.selection.$from.parent.content.size
    ? editor.commands.splitListItem('listItem')
    : editor.commands.liftListItem('listItem')
}

/** Sends the text on Enter. Answers whether the key was used. */
export function handleSendKey(
  editor: Editor | null,
  event: KeyboardEvent,
  send: () => void
): boolean {
  if (event.key !== 'Enter' || event.ctrlKey || event.altKey || event.metaKey || event.isComposing)
    return false
  if (event.shiftKey) {
    const handled = !!editor && continueList(editor)
    if (handled) event.preventDefault()
    return handled
  }
  event.preventDefault()
  send()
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
