import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from '../../actionReply.ts'

const name = z
  .string()
  .regex(/^[a-zA-Z0-9_.-]+$/)
  .max(100)
const branch = z
  .string()
  .min(1)
  .max(255)
  .refine((value) => !value.startsWith('-') && !/[\s~^:?*[\\]/.test(value))
export const githubAccountSchema = z
  .object({ id: z.number().int().positive(), login: z.string(), avatarUrl: z.url() })
  .strict()
export const githubBindingSchema = z
  .object({
    accountId: z.number().int().positive(),
    repositoryId: z.number().int().positive(),
    owner: name,
    repository: name,
    remote: name,
    baseBranch: branch
  })
  .strict()
export const githubPullRequestSchema = z
  .object({
    number: z.number().int().positive(),
    title: z.string(),
    body: z.string(),
    url: z.url(),
    state: z.enum(['open', 'closed', 'merged']),
    draft: z.boolean(),
    headBranch: z.string(),
    baseBranch: z.string(),
    headCommit: z.string(),
    syncedAt: z.iso.datetime()
  })
  .strict()
export const githubApprovalSchema = z
  .object({
    headCommit: z.string().regex(/^[0-9a-f]{40,64}$/),
    branch,
    binding: githubBindingSchema,
    skipReview: z.literal(true).optional()
  })
  .strict()
export const githubPullRequestOptionSchema = githubPullRequestSchema
  .pick({
    number: true,
    title: true,
    url: true,
    state: true,
    draft: true,
    headBranch: true,
    baseBranch: true
  })
  .extend({ linkable: z.boolean() })
export const githubCommitFileSchema = z
  .object({
    path: z.string().min(1),
    added: z.number().int().nonnegative().nullable(),
    removed: z.number().int().nonnegative().nullable()
  })
  .strict()
export const githubCommitSchema = z
  .object({
    hash: z.string().regex(/^[0-9a-f]{40,64}$/),
    title: z.string(),
    files: z.array(githubCommitFileSchema)
  })
  .strict()
export const githubPreviewSchema = z
  .object({
    approval: githubApprovalSchema,
    title: z.string(),
    body: z.string(),
    commits: z.array(githubCommitSchema),
    defaultTargetBranch: branch
  })
  .strict()
export const githubBranchPublicationStatusSchema = z
  .object({
    state: z.enum(['unpublished', 'publishing', 'published', 'unpushed', 'failed', 'unknown']),
    branch: z.string().nullable(),
    localCommit: z.string().nullable(),
    remoteCommit: z.string().nullable(),
    message: z.string().optional(),
    error: z.string().optional()
  })
  .strict()
/** Requests about the branch of a Work Item, which publishes without a pull request. */
export const githubBranchRequestSchema = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('branchStatus'), projectId: z.uuid(), workItemId: z.uuid() })
    .strict(),
  z
    .object({ action: z.literal('publishBranch'), projectId: z.uuid(), workItemId: z.uuid() })
    .strict()
])
/** Requests about the account, the connection of a Project and pull requests. */
export const githubPullRequestRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('account') }).strict(),
  z.object({ action: z.literal('project'), projectId: z.uuid() }).strict(),
  z.object({ action: z.literal('repository'), projectId: z.uuid(), remote: name }).strict(),
  z
    .object({ action: z.literal('bind'), projectId: z.uuid(), remote: name, baseBranch: branch })
    .strict(),
  z.object({ action: z.literal('unbind'), projectId: z.uuid() }).strict(),
  z
    .object({ action: z.literal('syncWorkItem'), projectId: z.uuid(), workItemId: z.uuid() })
    .strict(),
  z
    .object({ action: z.literal('pullRequests'), projectId: z.uuid(), workItemId: z.uuid() })
    .strict(),
  z
    .object({
      action: z.literal('preview'),
      projectId: z.uuid(),
      workItemId: z.uuid(),
      metadataOnly: z.literal(true).optional(),
      skipReview: z.literal(true).optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('publish'),
      projectId: z.uuid(),
      workItemId: z.uuid(),
      approval: githubApprovalSchema
    })
    .strict(),
  z
    .object({
      action: z.literal('createPullRequest'),
      baseBranch: branch,
      projectId: z.uuid(),
      workItemId: z.uuid(),
      approval: githubApprovalSchema,
      title: z.string().trim().min(1).max(256),
      body: z.string().max(65000),
      draft: z.boolean()
    })
    .strict(),
  z
    .object({
      action: z.literal('linkPullRequest'),
      projectId: z.uuid(),
      workItemId: z.uuid(),
      number: z.number().int().positive()
    })
    .strict()
])
export const githubRequestSchema = z.discriminatedUnion('action', [
  ...githubBranchRequestSchema.options,
  ...githubPullRequestRequestSchema.options
])
const publicationReply = { publication: githubBranchPublicationStatusSchema }
const pullRequestReply = { pullRequest: githubPullRequestSchema }
const githubReplies = {
  success: {},
  // What is still known although the request failed.
  failure: {
    reviewRequired: z.boolean().optional(),
    publication: githubBranchPublicationStatusSchema.optional(),
    pullRequest: githubPullRequestSchema.nullable().optional()
  },
  actions: {
    account: {
      account: githubAccountSchema.nullable(),
      cliStatus: z.enum(['missing', 'signed-out', 'connected'])
    },
    project: {
      binding: githubBindingSchema.nullable(),
      remotes: z.array(
        z.object({ name: z.string(), owner: z.string(), repository: z.string() }).strict()
      )
    },
    repository: { defaultBranch: branch, branches: z.array(branch) },
    bind: { binding: githubBindingSchema },
    syncWorkItem: {
      connected: z.boolean(),
      branch: z.string().nullable(),
      pullRequest: githubPullRequestSchema.nullable(),
      message: z.string().optional()
    },
    branchStatus: publicationReply,
    publishBranch: publicationReply,
    pullRequests: { pullRequests: z.array(githubPullRequestOptionSchema) },
    preview: { preview: githubPreviewSchema },
    createPullRequest: pullRequestReply,
    linkPullRequest: pullRequestReply
  }
} satisfies ReplyContract
export type GitHubAccount = z.infer<typeof githubAccountSchema>
export type GitHubBinding = z.infer<typeof githubBindingSchema>
export type GitHubPullRequest = z.infer<typeof githubPullRequestSchema>
export type GitHubPullRequestOption = z.infer<typeof githubPullRequestOptionSchema>
export type GitHubApproval = z.infer<typeof githubApprovalSchema>
export type GitHubPreview = z.infer<typeof githubPreviewSchema>
export type GitHubBranchPublicationStatus = z.infer<typeof githubBranchPublicationStatusSchema>
export type GitHubBranchRequest = z.infer<typeof githubBranchRequestSchema>
export type GitHubPullRequestRequest = z.infer<typeof githubPullRequestRequestSchema>
export type GitHubRequest = z.infer<typeof githubRequestSchema>
export type GitHubReply<Action extends GitHubRequest['action'] = GitHubRequest['action']> =
  ActionReply<typeof githubReplies, Action>
export function githubReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof githubReplies, Request['action']>> {
  return replySchemaFor(githubReplies, request)
}
export interface GitHubAPI {
  request: <Request extends GitHubRequest>(
    request: Request
  ) => Promise<GitHubReply<Request['action']>>
  /** Reports that a connection, branch or pull request may have changed, in any window. */
  onChanged: (listener: () => void) => () => void
}

export type GitHubCommitFile = z.infer<typeof githubCommitFileSchema>
export type GitHubCommit = z.infer<typeof githubCommitSchema>
