export async function convertHtmlToMarkdown(html: string): Promise<string> {
  if (html.includes('data-skill-id=')) {
    const document = new DOMParser().parseFromString(html, 'text/html')
    for (const mention of document.querySelectorAll<HTMLElement>('span[data-skill-id]')) {
      mention.replaceWith(
        document.createTextNode(`$${mention.dataset.skill}@${mention.dataset.skillId}`)
      )
    }
    html = document.body.innerHTML
  }
  const { toMarkdown } = await import('@mdgate/html')
  return toMarkdown(new TextEncoder().encode(html), { path: 'content.html' })
}
