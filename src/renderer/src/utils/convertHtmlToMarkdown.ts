import { validateContextChip, type ContextChip } from '../../../shared/contextChips.ts'

function makePlaceholderPrefix(html: string): string {
  let prefix = 'CUBITCONTEXTCHIP'
  while (html.includes(prefix)) prefix += 'X'
  return prefix
}

export async function convertComposerHtml(
  html: string
): Promise<{ markdown: string; context: ContextChip[] }> {
  const context: ContextChip[] = []
  const placeholders: Array<{ token: string; label: string }> = []
  if (html.includes('data-skill-id=') || html.includes('data-context-chip=')) {
    const document = new DOMParser().parseFromString(html, 'text/html')
    for (const mention of document.querySelectorAll<HTMLElement>('span[data-skill-id]')) {
      mention.replaceWith(
        document.createTextNode(`$${mention.dataset.skill}@${mention.dataset.skillId}`)
      )
    }
    const prefix = makePlaceholderPrefix(html)
    for (const element of document.querySelectorAll<HTMLElement>('span[data-context-chip]')) {
      const raw = element.getAttribute('data-context-chip')
      if (!raw) continue
      let parsedJson: unknown
      try {
        parsedJson = JSON.parse(raw)
      } catch {
        throw new Error('Invalid quoted context.')
      }
      const validation = validateContextChip(parsedJson)
      if (!validation.ok) throw new Error(validation.error)
      const token = `${prefix}${placeholders.length}END`
      context.push(validation.chip)
      placeholders.push({ token, label: validation.chip.label })
      element.replaceWith(document.createTextNode(token))
    }
    html = document.body.innerHTML
  }
  const { toMarkdown } = await import('@mdgate/html')
  let markdown = await toMarkdown(new TextEncoder().encode(html), { path: 'content.html' })
  for (const { token, label } of placeholders) {
    markdown = markdown.replace(token, () => `[${label}]`)
  }
  return { markdown, context }
}

export async function convertHtmlToMarkdown(html: string): Promise<string> {
  return (await convertComposerHtml(html)).markdown
}
