import { z } from 'zod'
import type {
  GitHubBinding,
  GitHubPullRequestApprovals,
  GitHubPullRequestCheck,
  GitHubPullRequestRequirements
} from '../../../shared/integrations/github/contracts.ts'
import type { GitHubClient } from './GitHubClient.ts'

const pullRequestRequirementsQuery = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      isDraft
      mergeable
      mergeStateStatus
      reviewDecision
      checksUrl
      baseRef {
        refUpdateRule {
          requiredApprovingReviewCount
          requiredStatusCheckContexts
        }
        rules(first: 100) {
          nodes {
            parameters {
              ... on PullRequestParameters {
                requiredApprovingReviewCount
              }
              ... on RequiredStatusChecksParameters {
                requiredStatusChecks {
                  context
                }
              }
            }
          }
        }
      }
      latestOpinionatedReviews(last: 100) {
        nodes {
          state
        }
      }
      statusCheckRollup {
        contexts(first: 100) {
          nodes {
            __typename
            ... on CheckRun {
              name
              status
              conclusion
              detailsUrl
              url
              isRequired(pullRequestNumber: $number)
            }
            ... on StatusContext {
              context
              state
              targetUrl
              isRequired(pullRequestNumber: $number)
            }
          }
        }
      }
    }
  }
}`

const checkRunNodeSchema = z.object({
  __typename: z.literal('CheckRun'),
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable().optional(),
  detailsUrl: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  isRequired: z.boolean().nullable().optional()
})

const statusContextNodeSchema = z.object({
  __typename: z.literal('StatusContext'),
  context: z.string(),
  state: z.string(),
  targetUrl: z.string().nullable().optional(),
  isRequired: z.boolean().nullable().optional()
})

const rollupContextNodeSchema = z
  .union([checkRunNodeSchema, statusContextNodeSchema, z.object({ __typename: z.string() })])
  .nullable()

const ruleParametersSchema = z
  .object({
    requiredApprovingReviewCount: z.number().int().nonnegative().nullable().optional(),
    requiredStatusChecks: z
      .array(z.object({ context: z.string() }))
      .nullable()
      .optional()
  })
  .nullable()
  .optional()

const pullRequestNodeSchema = z.object({
  isDraft: z.boolean().optional().default(false),
  mergeable: z.string().nullable().optional(),
  mergeStateStatus: z.string().nullable().optional(),
  reviewDecision: z.string().nullable().optional(),
  checksUrl: z.string().nullable().optional(),
  baseRef: z
    .object({
      refUpdateRule: z
        .object({
          requiredApprovingReviewCount: z.number().int().nonnegative().nullable().optional(),
          requiredStatusCheckContexts: z.array(z.string().nullable()).nullable().optional()
        })
        .nullable()
        .optional(),
      rules: z
        .object({
          nodes: z
            .array(z.object({ parameters: ruleParametersSchema }).nullable())
            .nullable()
            .optional()
        })
        .nullable()
        .optional()
    })
    .nullable()
    .optional(),
  latestOpinionatedReviews: z
    .object({
      nodes: z
        .array(z.object({ state: z.string() }).nullable())
        .nullable()
        .optional()
    })
    .nullable()
    .optional(),
  statusCheckRollup: z
    .object({
      contexts: z
        .object({
          nodes: z.array(rollupContextNodeSchema).nullable().optional()
        })
        .nullable()
        .optional()
    })
    .nullable()
    .optional()
})

const requirementsResponseSchema = z.object({
  data: z
    .object({
      repository: z
        .object({
          pullRequest: pullRequestNodeSchema.nullable().optional()
        })
        .nullable()
        .optional()
    })
    .nullable()
    .optional(),
  errors: z.array(z.unknown()).optional()
})

type PullRequestNode = z.infer<typeof pullRequestNodeSchema>

function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null
  } catch {
    return null
  }
}

function checkRunResult(
  status: string,
  conclusion: string | null | undefined
): GitHubPullRequestCheck['result'] {
  if (status !== 'COMPLETED') return 'running'
  if (conclusion === 'SUCCESS' || conclusion === 'NEUTRAL' || conclusion === 'SKIPPED')
    return 'passed'
  return 'failed'
}

function statusContextResult(state: string): GitHubPullRequestCheck['result'] {
  if (state === 'SUCCESS') return 'passed'
  if (state === 'PENDING' || state === 'EXPECTED') return 'running'
  return 'failed'
}

function configuredRequiredChecks(pr: PullRequestNode): string[] {
  const names = new Set<string>()
  for (const context of pr.baseRef?.refUpdateRule?.requiredStatusCheckContexts ?? []) {
    if (context) names.add(context)
  }
  for (const rule of pr.baseRef?.rules?.nodes ?? []) {
    for (const check of rule?.parameters?.requiredStatusChecks ?? []) {
      if (check.context) names.add(check.context)
    }
  }
  return [...names]
}

function readChecks(
  pr: PullRequestNode
): { required: GitHubPullRequestCheck[]; optional: GitHubPullRequestCheck[] } | null {
  const required: GitHubPullRequestCheck[] = []
  const optional: GitHubPullRequestCheck[] = []
  const reportedRequiredNames = new Set<string>()

  for (const node of pr.statusCheckRollup?.contexts?.nodes ?? []) {
    if (!node) continue
    if (node.__typename === 'CheckRun' && 'name' in node) {
      if (node.isRequired == null) return null
      if (!node.name) continue
      const check: GitHubPullRequestCheck = {
        name: node.name,
        result: checkRunResult(node.status, node.conclusion),
        url: safeHttpUrl(node.detailsUrl) ?? safeHttpUrl(node.url)
      }
      if (node.isRequired) {
        required.push(check)
        reportedRequiredNames.add(check.name)
      } else optional.push(check)
    } else if (node.__typename === 'StatusContext' && 'context' in node) {
      if (node.isRequired == null) return null
      if (!node.context) continue
      const check: GitHubPullRequestCheck = {
        name: node.context,
        result: statusContextResult(node.state),
        url: safeHttpUrl(node.targetUrl)
      }
      if (node.isRequired) {
        required.push(check)
        reportedRequiredNames.add(check.name)
      } else optional.push(check)
    }
  }

  for (const name of configuredRequiredChecks(pr)) {
    if (!reportedRequiredNames.has(name)) required.push({ name, result: 'running', url: null })
  }

  return { required, optional }
}

function readApprovals(pr: PullRequestNode): GitHubPullRequestApprovals {
  const rulesetCounts = (pr.baseRef?.rules?.nodes ?? []).map(
    (rule) => rule?.parameters?.requiredApprovingReviewCount ?? 0
  )
  const requiredCount = Math.max(
    0,
    pr.baseRef?.refUpdateRule?.requiredApprovingReviewCount ?? 0,
    ...rulesetCounts
  )
  const approvedCount = (pr.latestOpinionatedReviews?.nodes ?? []).filter(
    (review) => review?.state === 'APPROVED'
  ).length
  const changesRequested = pr.reviewDecision === 'CHANGES_REQUESTED'
  if (pr.reviewDecision === 'APPROVED') return { missing: 0, changesRequested: false }
  if (pr.reviewDecision === 'REVIEW_REQUIRED') {
    return {
      missing: requiredCount > 0 ? Math.max(1, requiredCount - approvedCount) : null,
      changesRequested
    }
  }
  return { missing: Math.max(0, requiredCount - approvedCount), changesRequested }
}

/** Reads what GitHub still requires for a pull request and which optional checks have not passed. */
export class PullRequestRequirements {
  private readonly client: GitHubClient

  constructor(client: GitHubClient) {
    this.client = client
  }

  async read(binding: GitHubBinding, number: number): Promise<GitHubPullRequestRequirements> {
    try {
      const response = await this.client.api('graphql', requirementsResponseSchema, {
        query: pullRequestRequirementsQuery,
        variables: { owner: binding.owner, name: binding.repository, number }
      })
      if (response.errors?.length) return { status: 'unavailable' }
      const pr = response.data?.repository?.pullRequest
      if (!pr) return { status: 'unavailable' }
      const checks = readChecks(pr)
      if (!checks) return { status: 'unavailable' }
      const approvals = readApprovals(pr)
      const conflicts = pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY'
      const hasRequiredBlocker =
        conflicts ||
        approvals.changesRequested ||
        approvals.missing === null ||
        approvals.missing > 0 ||
        checks.required.some(({ result }) => result !== 'passed')
      if (!pr.isDraft && pr.mergeStateStatus === 'BLOCKED' && !hasRequiredBlocker)
        return { status: 'unavailable' }
      return {
        status: 'available',
        required: checks.required,
        optional: checks.optional,
        approvals,
        conflicts,
        checksUrl: safeHttpUrl(pr.checksUrl)
      }
    } catch {
      return { status: 'unavailable' }
    }
  }
}
