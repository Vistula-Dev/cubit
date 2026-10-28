import type { WorkItemData } from '../../../shared/projects.ts'

export async function publicationDescription(description: string): Promise<string> {
  if (!/^\s*<(?:p|div|h[1-6]|ul|ol|blockquote|pre)(?:\s|>)/i.test(description)) return description
  const { toMarkdown } = await import('@mdgate/html')
  return toMarkdown(new TextEncoder().encode(description), { path: 'content.html' })
}

export async function publicationContent(item: WorkItemData): Promise<string> {
  const input = item.executionInput
  return [
    `## Scope\n${await publicationDescription(item.description)}`,
    `## Exclusions\n${input?.ticket.exclusions || 'Not separately recorded; review the scope above.'}`,
    `## Acceptance criteria\n${input?.ticket.acceptanceCriteria.map((text) => `- ${text}`).join('\n') || 'Not separately recorded; review the scope above.'}`,
    `## Relevant accepted decisions\n${input?.decisions.map((decision) => `- ${decision.text}`).join('\n') || 'No separate accepted decisions recorded.'}`
  ].join('\n\n')
}
