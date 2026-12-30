import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

/** Loaded on demand by editors that format pasted Markdown and the lazy task-source view. */
export function markdownToHtml(markdown: string): string {
  return renderToStaticMarkup(
    <ReactMarkdown rehypePlugins={[rehypeRaw, rehypeSanitize]} remarkPlugins={[remarkGfm]}>
      {markdown}
    </ReactMarkdown>
  )
}
