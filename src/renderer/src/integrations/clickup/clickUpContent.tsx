import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

export interface ClickUpContent {
  name: string
  description: string
  status: string
}

export function clickUpDescriptionHtml(markdown: string): string {
  return renderToStaticMarkup(
    <ReactMarkdown rehypePlugins={[rehypeRaw, rehypeSanitize]} remarkPlugins={[remarkGfm]}>
      {markdown}
    </ReactMarkdown>
  )
}

export function clickUpEditorContent(content: ClickUpContent): ClickUpContent {
  return { ...content, description: clickUpDescriptionHtml(content.description) }
}

export function sameClickUpContent(left: ClickUpContent, right: ClickUpContent): boolean {
  return (
    left.name === right.name &&
    left.description === right.description &&
    left.status === right.status
  )
}
