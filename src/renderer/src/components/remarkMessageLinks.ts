import { messageLinkPattern } from '../../../shared/messageLink.ts'
import { replaceMarkdownText, type MarkdownNode } from './replaceMarkdownText.ts'

/** Makes pasted links to messages clickable. Markdown recognizes only web addresses by itself. */
export function remarkMessageLinks(): (tree: MarkdownNode) => void {
  return (tree) =>
    replaceMarkdownText(tree, messageLinkPattern, ([url]) => [
      { type: 'link', url, children: [{ type: 'text', value: 'Linked message' }] }
    ])
}
