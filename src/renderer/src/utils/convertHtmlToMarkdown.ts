import { toMarkdown } from '@mdgate/html'

export function convertHtmlToMarkdown(html: string): Promise<string> {
  return toMarkdown(new TextEncoder().encode(html), { path: 'content.html' })
}
