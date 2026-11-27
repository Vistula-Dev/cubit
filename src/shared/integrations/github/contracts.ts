import { z } from 'zod'

const name = z
  .string()
  .regex(/^[a-zA-Z0-9_.-]+$/)
  .max(100)
const branch = z
  .string()
  .min(1)
  .max(255)
  .refine((value) => !value.startsWith('-') && !/[\s~^:?*[\\]/.test(value))
export const githubMergeMethods = ['squash', 'merge', 'rebase'] as const
export const githubMergeMethodSchema = z.enum(githubMergeMethods)
export const githubMergeOptionsSchema = z
  .object({
    methods: z.array(githubMergeMethodSchema),
    autoMergeAllowed: z.boolean()
  })
  .strict()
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
    baseBranch: branch,
    mergeMethod: githubMergeMethodSchema.default('squash'),
    autoMerge: z.boolean().default(false)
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
    // GitHub's mergeable_state; null until GitHub reports it for a single pull request.
    mergeState: z.string().nullable().default(null),
    autoMerge: z.boolean().default(false),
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
export const githubRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('account') }).strict(),
  z.object({ action: z.literal('project'), projectId: z.uuid() }).strict(),
  z.object({ action: z.literal('repository'), projectId: z.uuid(), remote: name }).strict(),
  z
    .object({
      action: z.literal('bind'),
      projectId: z.uuid(),
      remote: name,
      baseBranch: branch,
      mergeMethod: githubMergeMethodSchema.optional(),
      autoMerge: z.boolean().optional()
    })
    .strict(),
  z.object({ action: z.literal('unbind'), projectId: z.uuid() }).strict(),
  z.object({ action: z.literal('workItem'), projectId: z.uuid(), workItemId: z.uuid() }).strict(),
  z
    .object({ action: z.literal('branchStatus'), projectId: z.uuid(), workItemId: z.uuid() })
    .strict(),
  z
    .object({ action: z.literal('publishBranch'), projectId: z.uuid(), workItemId: z.uuid() })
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
      action: z.literal('mergePullRequest'),
      projectId: z.uuid(),
      workItemId: z.uuid(),
      method: githubMergeMethodSchema,
      headCommit: z.string().regex(/^[0-9a-f]{40,64}$/)
    })
    .strict(),
  z
    .object({
      action: z.literal('setAutoMerge'),
      projectId: z.uuid(),
      workItemId: z.uuid(),
      enabled: z.boolean(),
      headCommit: z.string().regex(/^[0-9a-f]{40,64}$/)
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
export const githubReplySchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      account: githubAccountSchema.nullable().optional(),
      cliStatus: z.enum(['missing', 'signed-out', 'connected']).optional(),
      binding: githubBindingSchema.nullable().optional(),
      connected: z.boolean().optional(),
      publication: githubBranchPublicationStatusSchema.optional(),
      defaultBranch: branch.optional(),
      branches: z.array(branch).optional(),
      mergeOptions: githubMergeOptionsSchema.optional(),
      reviewedCommit: z.string().nullable().optional(),
      remotes: z
        .array(z.object({ name: z.string(), owner: z.string(), repository: z.string() }).strict())
        .optional(),
      pullRequest: githubPullRequestSchema.nullable().optional(),
      pullRequests: z.array(githubPullRequestOptionSchema).optional(),
      branch: z.string().nullable().optional(),
      preview: githubPreviewSchema.optional(),
      message: z.string().optional()
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      error: z.string(),
      reviewRequired: z.boolean().optional(),
      publication: githubBranchPublicationStatusSchema.optional(),
      pullRequest: githubPullRequestSchema.nullable().optional()
    })
    .strict()
])
export type GitHubMergeMethod = z.infer<typeof githubMergeMethodSchema>
export type GitHubMergeOptions = z.infer<typeof githubMergeOptionsSchema>
export type GitHubAccount = z.infer<typeof githubAccountSchema>
export type GitHubBinding = z.infer<typeof githubBindingSchema>
export type GitHubPullRequest = z.infer<typeof githubPullRequestSchema>
export type GitHubPullRequestOption = z.infer<typeof githubPullRequestOptionSchema>
export type GitHubApproval = z.infer<typeof githubApprovalSchema>
export type GitHubPreview = z.infer<typeof githubPreviewSchema>
export type GitHubBranchPublicationStatus = z.infer<typeof githubBranchPublicationStatusSchema>
export type GitHubRequest = z.infer<typeof githubRequestSchema>
export type GitHubReply = z.infer<typeof githubReplySchema>
export interface GitHubAPI {
  request: (request: GitHubRequest) => Promise<GitHubReply>
}

export type GitHubCommitFile = z.infer<typeof githubCommitFileSchema>
export type GitHubCommit = z.infer<typeof githubCommitSchema>
