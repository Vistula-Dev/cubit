import { ideaSourceSchema } from './ideas/ideaEvidence.ts'
import type { IdeaSource } from './ideas/ideas.ts'

const prefix = 'cubit://message/'
const id = '[0-9a-fA-F-]{36}'

/** Finds message links in text. */
export const messageLinkPattern = new RegExp(`${prefix}${id}/${id}/${id}`, 'g')

/** A link that opens a message when it is clicked in Cubit. The operating system does not know it. */
export function messageLink({ conversationId, turnId, messageId }: IdeaSource): string {
  return `${prefix}${conversationId}/${turnId}/${messageId}`
}

export function parseMessageLink(url: string): IdeaSource | null {
  if (!url.startsWith(prefix)) return null
  const [conversationId, turnId, messageId, ...rest] = url.slice(prefix.length).split('/')
  const source = ideaSourceSchema.safeParse({ conversationId, turnId, messageId })
  return source.success && !rest.length ? source.data : null
}
