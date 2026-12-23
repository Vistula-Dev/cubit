import type { ConversationCitation } from '../../../shared/conversations'

/** The parts of a Markdown syntax tree node that citations touch. */
interface MarkdownNode {
  type: string
  value?: string
  url?: string
  data?: { hProperties: { className: string[] } }
  children?: MarkdownNode[]
}

export function remarkSearchCitations(
  citations: ConversationCitation[] = []
): (tree: MarkdownNode) => void {
  const sources = new Map(citations.map((citation) => [citation.refId, citation]))
  const marker = /\uE200cite\uE202([^\uE201]+)\uE201/g
  return (tree) => {
    const visit = (node: MarkdownNode): void => {
      if (!node.children || node.type === 'link' || node.type === 'linkReference') return
      for (let index = 0; index < node.children.length; index++) {
        const child = node.children[index]
        if (child.type !== 'text' || !child.value) {
          visit(child)
          continue
        }
        const parts: MarkdownNode[] = []
        let start = 0
        for (const match of child.value.matchAll(marker)) {
          if (match.index > start)
            parts.push({ type: 'text', value: child.value.slice(start, match.index) })
          match[1].split('\uE202').forEach((id) => {
            parts.push({ type: 'text', value: ' ' })
            const source = sources.get(id)
            parts.push(
              source
                ? {
                    type: 'link',
                    url: source.url,
                    data: { hProperties: { className: ['search-citation'] } },
                    children: [{ type: 'text', value: source.title }]
                  }
                : { type: 'text', value: 'Source unavailable' }
            )
          })
          start = match.index + match[0].length
        }
        if (!parts.length) continue
        if (start < child.value.length)
          parts.push({ type: 'text', value: child.value.slice(start) })
        node.children.splice(index, 1, ...parts)
        index += parts.length - 1
      }
    }
    visit(tree)
  }
}
