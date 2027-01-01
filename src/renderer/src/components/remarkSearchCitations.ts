import type { ConversationCitation } from '../../../shared/conversations'
import { replaceMarkdownText, type MarkdownNode } from './replaceMarkdownText.ts'

const marker = /\uE200cite\uE202([^\uE201]+)\uE201/g

export function remarkSearchCitations(
  citations: ConversationCitation[] = []
): (tree: MarkdownNode) => void {
  const sources = new Map(citations.map((citation) => [citation.refId, citation]))
  return (tree) =>
    replaceMarkdownText(tree, marker, (match) =>
      match[1].split('\uE202').flatMap((id): MarkdownNode[] => {
        const source = sources.get(id)
        return [
          { type: 'text', value: ' ' },
          source
            ? {
                type: 'link',
                url: source.url,
                data: { hProperties: { className: ['search-citation'] } },
                children: [{ type: 'text', value: source.title }]
              }
            : { type: 'text', value: 'Source unavailable' }
        ]
      })
    )
}
