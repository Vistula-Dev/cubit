import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

export interface TaskContent {
  name: string
  description: string
}

export function taskDescriptionHtml(markdown: string): string {
  return renderToStaticMarkup(
    <ReactMarkdown rehypePlugins={[rehypeRaw, rehypeSanitize]} remarkPlugins={[remarkGfm]}>
      {markdown}
    </ReactMarkdown>
  )
}

export function taskEditorContent(content: TaskContent): TaskContent {
  return { ...content, description: taskDescriptionHtml(content.description) }
}

export function sameTaskContent(left: TaskContent, right: TaskContent): boolean {
  return left.name === right.name && left.description === right.description
}
