import { memo } from 'react'
import ReactMarkdown, { type UrlTransform } from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'

const safeUrl: UrlTransform = (url) => (/^(https?:|mailto:)/i.test(url) ? url : '')

export const AssistantMarkdown = memo(function AssistantMarkdown({
  content
}: {
  content: string
}): React.JSX.Element {
  return (
    <div className="assistant-markdown">
      <ReactMarkdown
        components={{
          a: ({ children, href }) =>
            href ? (
              <a href={href} rel="noreferrer" target="_blank">
                {children}
              </a>
            ) : (
              <>{children}</>
            )
        }}
        rehypePlugins={[rehypeRaw, rehypeSanitize]}
        remarkPlugins={[remarkGfm]}
        urlTransform={safeUrl}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
