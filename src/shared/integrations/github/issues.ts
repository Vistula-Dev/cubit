import { z } from 'zod'
import { clickUpRequestSchema, clickUpReplySchema } from '../clickup/contracts.ts'

export const issueBrowserRequestSchema = z
  .object({
    action: z.literal('browse'),
    projectId: z.uuid(),
    repositoryId: z.string().regex(/^\d+$/),
    query: z.string().trim().max(500).default(''),
    state: z.enum(['open', 'closed', 'all']).default('open'),
    mine: z.boolean().default(false),
    page: z.number().int().min(1).max(1000).default(1)
  })
  .strict()
export const githubIssuesRequestSchema = z.union([
  clickUpRequestSchema,
  z.object({ action: z.literal('remotes'), projectId: z.uuid() }).strict(),
  issueBrowserRequestSchema
])
export const issueSummarySchema = z.object({
  id: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  url: z.url(),
  state: z.enum(['open', 'closed'])
})
export const githubIssuesReplySchema = z.discriminatedUnion('ok', [
  clickUpReplySchema.options[0].extend({
    remotes: z.array(z.object({ id: z.string(), name: z.string(), remote: z.string() })).optional(),
    browser: z
      .object({ issues: z.array(issueSummarySchema), page: z.number(), hasNext: z.boolean() })
      .optional()
  }),
  clickUpReplySchema.options[1]
])
export type GitHubIssuesRequest = z.input<typeof githubIssuesRequestSchema>
export type GitHubIssuesReply = z.infer<typeof githubIssuesReplySchema>
export type IssueBrowserRequest = z.infer<typeof issueBrowserRequestSchema>
export interface GitHubIssuesAPI {
  request: (request: GitHubIssuesRequest) => Promise<GitHubIssuesReply>
  onChanged: (listener: () => void) => () => void
}

export function parseIssueReference(
  value: string,
  repositoryId: string,
  repositoryName: string
): string | null {
  const number = Number(/^#?(\d+)$/.exec(value.trim())?.[1])
  if (Number.isSafeInteger(number) && number > 0) return `${repositoryId}_${number}`
  const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)\/?$/.exec(value.trim())
  return match &&
    match[1].toLowerCase() === repositoryName.toLowerCase() &&
    Number.isSafeInteger(Number(match[2])) &&
    Number(match[2]) > 0
    ? `${repositoryId}_${Number(match[2])}`
    : null
}
