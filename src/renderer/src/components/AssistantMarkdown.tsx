import { memo } from 'react'
import ReactMarkdown, { type UrlTransform } from 'react-markdown'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import type { ConversationCitation } from '../../../shared/conversations'
import { remarkSearchCitations } from './remarkSearchCitations'
import { SearchCitation } from './SearchCitation'

const safeUrl: UrlTransform = (url) => (/^(https?:|mailto:)/i.test(url) ? url : '')
const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    a: [
      ...(defaultSchema.attributes?.a ?? []).filter(
        (attribute) => !Array.isArray(attribute) || attribute[0] !== 'className'
      ),
      ['className', 'data-footnote-backref', 'search-citation']
    ]
  }
}

export const AssistantMarkdown = memo(function AssistantMarkdown({
  content,
  citations = [],
  className = ''
}: {
  content: string
  citations?: ConversationCitation[]
  className?: string
}): React.JSX.Element {
  return (
    <div className={`assistant-markdown ${className}`}>
      <ReactMarkdown
        components={{
          a: ({ children, href, className }) =>
            href ? (
              className?.split(' ').includes('search-citation') ? (
                <SearchCitation key={href} href={href} title={String(children)} />
              ) : (
                <a href={href} rel="noreferrer" target="_blank">
                  {children}
                </a>
              )
            ) : (
              <>{children}</>
            )
        }}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema]]}
        remarkPlugins={[remarkGfm, [remarkSearchCitations, citations]]}
        urlTransform={safeUrl}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
