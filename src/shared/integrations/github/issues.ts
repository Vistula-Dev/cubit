import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from '../../actionReply.ts'
import {
  taskSourceReplies,
  taskSourceRequestSchema,
  type TaskSourceAPI
} from '../taskSources/contracts.ts'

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
const issuesOnlyRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('remotes'), projectId: z.uuid() }).strict(),
  issueBrowserRequestSchema
])
export const githubIssuesRequestSchema = z.discriminatedUnion('action', [
  ...taskSourceRequestSchema.options,
  ...issuesOnlyRequestSchema.options
])
export const issueSummarySchema = z.object({
  id: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  url: z.url(),
  state: z.enum(['open', 'closed']),
  /** Whether any saved Work Item, in any Project or archived, is linked to the Issue. */
  imported: z.boolean()
})
const issueRemoteSchema = z.object({ id: z.string(), name: z.string(), remote: z.string() })
export type IssueRemote = z.infer<typeof issueRemoteSchema>
const issuePageSchema = z.object({
  issues: z.array(issueSummarySchema),
  page: z.number(),
  hasNext: z.boolean()
})
export type IssuePage = z.infer<typeof issuePageSchema>
/** A page as GitHub returns it, before it is compared with saved Work Items. */
export type RemoteIssuePage = Omit<IssuePage, 'issues'> & {
  issues: Omit<IssuePage['issues'][number], 'imported'>[]
}
const githubIssuesReplies = {
  ...taskSourceReplies,
  actions: {
    ...taskSourceReplies.actions,
    remotes: { remotes: z.array(issueRemoteSchema) },
    browse: { browser: issuePageSchema }
  }
} satisfies ReplyContract
type IssuesOnlyRequest = z.input<typeof issuesOnlyRequestSchema>
export type GitHubIssuesRequest = z.input<typeof githubIssuesRequestSchema>
export type GitHubIssuesReply<
  Action extends GitHubIssuesRequest['action'] = GitHubIssuesRequest['action']
> = ActionReply<typeof githubIssuesReplies, Action>
export function githubIssuesReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof githubIssuesReplies, Request['action']>> {
  return replySchemaFor(githubIssuesReplies, request)
}
export type IssueBrowserRequest = z.infer<typeof issueBrowserRequestSchema>
export interface GitHubIssuesAPI extends TaskSourceAPI {
  request: TaskSourceAPI['request'] &
    (<Request extends IssuesOnlyRequest>(
      request: Request
    ) => Promise<GitHubIssuesReply<Request['action']>>)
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
