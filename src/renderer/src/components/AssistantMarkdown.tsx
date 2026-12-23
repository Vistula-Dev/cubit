import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import ReactMarkdown, { type UrlTransform } from 'react-markdown'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import type { ConversationCitation } from '../../../shared/conversations'
import { remarkSearchCitations } from './remarkSearchCitations'
import { SearchCitation } from './SearchCitation'
import { fadeStreamingText } from './fadeStreamingText'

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

const streamingTokenFadeMs = 180

function useStreamingFadePlugin(
  content: string,
  fade: boolean
): (() => (tree: Parameters<typeof fadeStreamingText>[0]) => void) | null {
  const previousText = useRef('')
  const [fadedContent, setFadedContent] = useState<string | null>(null)
  let renderedText: string | undefined
  const fadePlugin =
    () =>
    (tree: Parameters<typeof fadeStreamingText>[0]): void => {
      renderedText = fadeStreamingText(tree, previousText.current)
    }
  useLayoutEffect(() => {
    if (renderedText !== undefined) previousText.current = renderedText
  })
  useEffect(() => {
    if (!fade) return
    const timer = setTimeout(() => setFadedContent(content), streamingTokenFadeMs)
    return () => clearTimeout(timer)
  }, [content, fade])
  return fade && fadedContent !== content ? fadePlugin : null
}

export const AssistantMarkdown = memo(function AssistantMarkdown({
  content,
  citations = [],
  className = '',
  fade = false
}: {
  content: string
  citations?: ConversationCitation[]
  className?: string
  fade?: boolean
}): React.JSX.Element {
  const fadePlugin = useStreamingFadePlugin(content, fade)
  return (
    <div className={`assistant-markdown ${className}`}>
      <ReactMarkdown
        components={{
          span: ({ node, ...props }) => (
            <span key={node?.properties?.['data-streaming-fade']?.toString()} {...props} />
          ),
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
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, sanitizeSchema],
          ...(fadePlugin ? [fadePlugin] : [])
        ]}
        remarkPlugins={[remarkGfm, [remarkSearchCitations, citations]]}
        urlTransform={safeUrl}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
