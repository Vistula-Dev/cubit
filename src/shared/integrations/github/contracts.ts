import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from '../../actionReply.ts'
import { contextChipSchema } from '../../contextChips.ts'
import { operationReceiptSchema } from '../../operationReceipt.ts'

const name = z
  .string()
  .regex(/^[a-zA-Z0-9_.-]+$/)
  .max(100)
const commit = z.string().regex(/^[0-9a-f]{40,64}$/)
const branch = z
  .string()
  .min(1)
  .max(255)
  .refine((value) => !value.startsWith('-') && !/[\s~^:?*[\\]/.test(value))
export const DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES = 2
export const githubPushTimeoutMinutesSchema = z
  .number()
  .int()
  .min(1)
  .max(15)
  .default(DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES)
export const githubMergeMethods = ['squash', 'merge', 'rebase'] as const
export const githubMergeMethodSchema = z.enum(githubMergeMethods)
export const githubMergeOptionsSchema = z
  .object({ methods: z.array(githubMergeMethodSchema), autoMergeAllowed: z.boolean() })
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
    autoMerge: z.boolean().default(false),
    pushTimeoutMinutes: githubPushTimeoutMinutesSchema
  })
  .strict()
export const githubPullRequestCheckSchema = z
  .object({
    name: z.string().min(1),
    result: z.enum(['passed', 'running', 'failed']),
    url: z.url().nullable()
  })
  .strict()
export const githubPullRequestApprovalsSchema = z
  .object({
    /** Approving reviews still missing, or null when GitHub requires review without a count. */
    missing: z.number().int().nonnegative().nullable(),
    changesRequested: z.boolean()
  })
  .strict()
export const githubPullRequestRequirementsSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('available'),
      required: z.array(githubPullRequestCheckSchema),
      optional: z.array(githubPullRequestCheckSchema),
      approvals: githubPullRequestApprovalsSchema,
      conflicts: z.boolean(),
      checksUrl: z.url().nullable()
    })
    .strict(),
  z
    .object({
      status: z.literal('unavailable')
    })
    .strict()
])
/** Something on GitHub that stops a pull request and that an agent can repair. */
export const githubPullRequestProblemSchema = z.discriminatedUnion('kind', [
  githubPullRequestCheckSchema.omit({ result: true }).extend({ kind: z.literal('check') }),
  z.object({ kind: z.literal('conflict') }).strict()
])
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
    /** What GitHub says about merging it now, or null while that is unknown. */
    mergeState: z.string().nullable().default(null),
    autoMerge: z.boolean().default(false),
    syncedAt: z.iso.datetime()
  })
  .strict()
export const githubApprovalSchema = z
  .object({
    headCommit: commit,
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
    hash: commit,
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
export const githubPushStepSchema = z.enum(['checking', 'pushing', 'confirming'])
/** The running or last push of a Work Item branch. */
export const githubPushSchema = z
  .object({
    projectId: z.uuid(),
    workItemId: z.uuid(),
    /** Null when no push is running. */
    step: githubPushStepSchema.nullable(),
    /** What is saved about it, or null until a first push is saved. */
    receipt: operationReceiptSchema.nullable()
  })
  .strict()
const githubPushesRequestSchema = z.object({ action: z.literal('pushes') }).strict()
const githubBranchRequestSchema = z
  .object({ action: z.literal('branchStatus'), projectId: z.uuid(), workItemId: z.uuid() })
  .strict()
/** Requests about the account, the connection of a Project and pull requests. */
export const githubPullRequestRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('account') }).strict(),
  z.object({ action: z.literal('project'), projectId: z.uuid() }).strict(),
  z.object({ action: z.literal('repository'), projectId: z.uuid(), remote: name }).strict(),
  z
    .object({
      action: z.literal('bind'),
      projectId: z.uuid(),
      remote: name,
      baseBranch: branch,
      mergeMethod: githubMergeMethodSchema,
      autoMerge: z.boolean(),
      pushTimeoutMinutes: githubPushTimeoutMinutesSchema
    })
    .strict(),
  z.object({ action: z.literal('unbind'), projectId: z.uuid() }).strict(),
  z.object({ action: z.literal('syncProject'), projectId: z.uuid() }).strict(),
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
  z.object({ action: z.literal('retryPush'), projectId: z.uuid(), workItemId: z.uuid() }).strict(),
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
      headCommit: commit
    })
    .strict(),
  z
    .object({
      action: z.literal('setAutoMerge'),
      projectId: z.uuid(),
      workItemId: z.uuid(),
      enabled: z.boolean(),
      headCommit: commit
    })
    .strict(),
  z
    .object({
      action: z.literal('describeProblem'),
      projectId: z.uuid(),
      workItemId: z.uuid(),
      problem: githubPullRequestProblemSchema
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
  githubBranchRequestSchema,
  githubPushesRequestSchema,
  ...githubPullRequestRequestSchema.options
])
const pullRequestReply = { pullRequest: githubPullRequestSchema }
const mergeReply = { ...pullRequestReply, message: z.string() }
const githubReplies = {
  success: {},
  // What is still known although the request failed.
  failure: {
    reviewRequired: z.boolean().optional(),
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
    repository: {
      defaultBranch: branch,
      branches: z.array(branch),
      mergeOptions: githubMergeOptionsSchema
    },
    bind: { binding: githubBindingSchema },
    syncProject: {},
    syncWorkItem: {
      connected: z.boolean(),
      branch: z.string().nullable(),
      pullRequest: githubPullRequestSchema.nullable(),
      message: z.string().optional(),
      /** How the pull request may merge while it is open. */
      merge: githubMergeOptionsSchema
        .extend({
          defaultMethod: githubMergeMethodSchema,
          reviewedCommit: z.string().nullable()
        })
        .optional(),
      /** What GitHub still requires and which optional checks have not passed. */
      requirements: githubPullRequestRequirementsSchema.optional()
    },
    branchStatus: { publication: githubBranchPublicationStatusSchema },
    pushes: { pushes: z.array(githubPushSchema) },
    pullRequests: { pullRequests: z.array(githubPullRequestOptionSchema) },
    preview: { preview: githubPreviewSchema },
    /** The problem as quoted content for a change request. */
    describeProblem: { context: contextChipSchema },
    // The message says why auto-merge, which the Project asks for, is not enabled.
    createPullRequest: { ...pullRequestReply, message: z.string().optional() },
    linkPullRequest: pullRequestReply,
    mergePullRequest: mergeReply,
    setAutoMerge: mergeReply
  }
} satisfies ReplyContract
export type GitHubMergeMethod = z.infer<typeof githubMergeMethodSchema>
export type GitHubMergeOptions = z.infer<typeof githubMergeOptionsSchema>
export type GitHubAccount = z.infer<typeof githubAccountSchema>
export type GitHubBinding = z.infer<typeof githubBindingSchema>
export type GitHubPullRequestCheck = z.infer<typeof githubPullRequestCheckSchema>
export type GitHubPullRequestApprovals = z.infer<typeof githubPullRequestApprovalsSchema>
export type GitHubPullRequestRequirements = z.infer<typeof githubPullRequestRequirementsSchema>
export type GitHubPullRequestProblem = z.infer<typeof githubPullRequestProblemSchema>
export type GitHubPullRequest = z.infer<typeof githubPullRequestSchema>
export type GitHubPullRequestOption = z.infer<typeof githubPullRequestOptionSchema>
export type GitHubApproval = z.infer<typeof githubApprovalSchema>
export type GitHubPreview = z.infer<typeof githubPreviewSchema>
export type GitHubBranchPublicationStatus = z.infer<typeof githubBranchPublicationStatusSchema>
export type GitHubPushStep = z.infer<typeof githubPushStepSchema>
export type GitHubPush = z.infer<typeof githubPushSchema>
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
  /** Receives every push after each step and result, in any window. */
  onPushesChanged: (listener: (pushes: GitHubPush[]) => void) => () => void
}

export type GitHubCommitFile = z.infer<typeof githubCommitFileSchema>
export type GitHubCommit = z.infer<typeof githubCommitSchema>
