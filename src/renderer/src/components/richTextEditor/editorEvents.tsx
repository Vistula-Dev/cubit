import type { Editor } from '@tiptap/react'

const markdownSyntax =
  /(^\s{0,3}(?:#{1,6} |[-*+] |\d+\. |> |```|\|.+\|)|\*\*|__|~~|\[[^\]]+\]\([^)]+\))/m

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

/** Inserts pasted Markdown as formatted text. Answers whether the paste was used. */
export function pasteMarkdown(editor: Editor | null, clipboard: DataTransfer | null): boolean {
  if (clipboard?.files.length) return false
  const value = clipboard?.getData('text/plain')
  if (!value || !markdownSyntax.test(value)) return false
  if (!editor) return false
  let bookmark = editor.state.selection.getBookmark()
  const update = ({
    transaction
  }: {
    transaction: import('@tiptap/pm/state').Transaction
  }): void => {
    bookmark = bookmark.map(transaction.mapping)
  }
  editor.on('transaction', update)
  void import('./markdownToHtml')
    .then(({ markdownToHtml }) => markdownToHtml(value))
    .catch(() => null)
    .then((html) => {
      editor.off('transaction', update)
      if (editor.isDestroyed) return
      const selection = bookmark.resolve(editor.state.doc)
      editor.commands.insertContentAt(
        { from: selection.from, to: selection.to },
        html ?? { type: 'text', text: value }
      )
    })
  return true
}
