import { memo, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import ReactMarkdown, { type UrlTransform } from 'react-markdown'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import { CopyIcon } from '@phosphor-icons/react'
import type { ConversationCitation } from '../../../shared/conversations'
import { remarkSearchCitations } from './remarkSearchCitations'
import { SearchCitation } from './SearchCitation'
import { fadeStreamingText } from './fadeStreamingText'
import { IconButton } from './IconButton'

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
const streamingTokenFadeFallbackMs = streamingTokenFadeMs + 50

function useStreamingFadePlugin(
  fade: boolean
): (() => (tree: Parameters<typeof fadeStreamingText>[0]) => void) | null {
  const previousText = useRef('')
  let renderedText: string | undefined
  const fadePlugin =
    () =>
    (tree: Parameters<typeof fadeStreamingText>[0]): void => {
      renderedText = fadeStreamingText(tree, previousText.current)
    }
  useLayoutEffect(() => {
    if (renderedText !== undefined) previousText.current = renderedText
  })
  return fade ? fadePlugin : null
}

function CodeBlock({ children }: { children?: ReactNode }): React.JSX.Element {
  const code = useRef<HTMLPreElement>(null)
  return (
    <div className="code-block group/code">
      <pre ref={code}>{children}</pre>
      <IconButton
        label="Copy code"
        icon={<CopyIcon />}
        className="sidebar-button m-2 opacity-0 group-focus-within/code:opacity-100 group-hover/code:opacity-100"
        onClick={() => {
          // Markdown rendering ends every block with a newline that is not part of the code.
          const text = code.current?.textContent?.replace(/\n$/, '') ?? ''
          void navigator.clipboard.writeText(text)
        }}
      />
    </div>
  )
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
  const container = useRef<HTMLDivElement>(null)
  const fadePlugin = useStreamingFadePlugin(fade)
  useEffect(() => {
    if (!fade) return
    const timer = setTimeout(() => {
      for (const node of container.current?.querySelectorAll('.streaming-token-fade') ?? [])
        node.classList.remove('streaming-token-fade')
    }, streamingTokenFadeFallbackMs)
    return () => clearTimeout(timer)
  }, [content, fade])
  return (
    <div ref={container} className={`assistant-markdown ${className}`}>
      <ReactMarkdown
        components={{
          pre: CodeBlock,
          span: ({ node, onAnimationEnd, ...props }) => (
            <span
              key={node?.properties?.['data-streaming-fade']?.toString()}
              {...props}
              onAnimationEnd={(event) => {
                event.currentTarget.classList.remove('streaming-token-fade')
                onAnimationEnd?.(event)
              }}
            />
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
          ...(content.includes('<')
            ? [
                rehypeRaw,
                [rehypeSanitize, sanitizeSchema] as [typeof rehypeSanitize, typeof sanitizeSchema]
              ]
            : []),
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
