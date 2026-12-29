import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { githubReplySchema } from '../../../../src/shared/integrations/github/contracts'
import { createGitHubTestContext } from './githubFixture'

const { fixture } = createGitHubTestContext()

test('syncWorkItem classifies required and optional checks, missing approvals, and conflicts in one additional request', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  f.setRequirements({
    isDraft: false,
    mergeable: 'CONFLICTING',
    mergeStateStatus: 'DIRTY',
    reviewDecision: 'REVIEW_REQUIRED',
    checksUrl: 'https://github.com/octocat/repo/pull/42/checks',
    baseRef: {
      refUpdateRule: {
        requiredApprovingReviewCount: 2,
        requiredStatusCheckContexts: ['build', 'expected-check']
      },
      rules: { nodes: [] }
    },
    latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }] },
    statusCheckRollup: {
      contexts: {
        nodes: [
          {
            __typename: 'CheckRun',
            name: 'build',
            status: 'IN_PROGRESS',
            conclusion: null,
            detailsUrl: 'https://github.com/octocat/repo/actions/runs/1/job/1',
            url: 'https://github.com/octocat/repo/runs/1',
            isRequired: true
          },
          {
            __typename: 'CheckRun',
            name: 'lint',
            status: 'COMPLETED',
            conclusion: 'FAILURE',
            detailsUrl: 'https://github.com/octocat/repo/actions/runs/1/job/2',
            url: 'https://github.com/octocat/repo/runs/2',
            isRequired: false
          },
          {
            __typename: 'CheckRun',
            name: 'unit',
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
            detailsUrl: 'https://github.com/octocat/repo/actions/runs/1/job/3',
            url: 'https://github.com/octocat/repo/runs/3',
            isRequired: true
          },
          {
            __typename: 'StatusContext',
            context: 'deploy/preview',
            state: 'PENDING',
            targetUrl: 'https://preview.example.com/42',
            isRequired: false
          },
          {
            __typename: 'StatusContext',
            context: 'security/scan',
            state: 'ERROR',
            targetUrl: 'javascript:alert(1)',
            isRequired: true
          }
        ]
      }
    }
  })

  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const api = jest.spyOn(f.client, 'api')
  const request = { action: 'syncWorkItem' as const, ...context }
  const reply = githubReplySchema(request).parse(await f.service.request(request))

  expect(reply).toMatchObject({
    ok: true,
    requirements: {
      status: 'available',
      required: [
        {
          name: 'build',
          result: 'running',
          url: 'https://github.com/octocat/repo/actions/runs/1/job/1'
        },
        {
          name: 'unit',
          result: 'passed',
          url: 'https://github.com/octocat/repo/actions/runs/1/job/3'
        },
        {
          name: 'security/scan',
          result: 'failed',
          url: null
        },
        {
          name: 'expected-check',
          result: 'running',
          url: null
        }
      ],
      optional: [
        {
          name: 'lint',
          result: 'failed',
          url: 'https://github.com/octocat/repo/actions/runs/1/job/2'
        },
        {
          name: 'deploy/preview',
          result: 'running',
          url: 'https://preview.example.com/42'
        }
      ],
      approvals: { missing: 1, changesRequested: false },
      conflicts: true,
      checksUrl: 'https://github.com/octocat/repo/pull/42/checks'
    }
  })
  // First sync warms the repository cache; a subsequent sync needs only the PR read and one GraphQL query.
  expect(api.mock.calls.filter(([path]) => path === 'graphql')).toHaveLength(1)
  api.mockClear()
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/repos/octocat/repo/pulls/42', 'graphql'])
})

test('missing approvals support rulesets, changes requested, and review required without count', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })

  f.setRequirements({
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    reviewDecision: 'REVIEW_REQUIRED',
    checksUrl: null,
    baseRef: {
      refUpdateRule: null,
      rules: {
        nodes: [{ parameters: { requiredApprovingReviewCount: 3 } }]
      }
    },
    latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }] },
    statusCheckRollup: null
  })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: { status: 'available', approvals: { missing: 2, changesRequested: false } }
  })

  f.setRequirements({
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    reviewDecision: 'REVIEW_REQUIRED',
    checksUrl: null,
    baseRef: { refUpdateRule: null, rules: { nodes: [] } },
    latestOpinionatedReviews: { nodes: [] },
    statusCheckRollup: null
  })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: { status: 'available', approvals: { missing: null, changesRequested: false } }
  })

  f.setRequirements({
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    reviewDecision: 'CHANGES_REQUESTED',
    checksUrl: null,
    baseRef: { refUpdateRule: { requiredApprovingReviewCount: 1 }, rules: { nodes: [] } },
    latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }, { state: 'CHANGES_REQUESTED' }] },
    statusCheckRollup: null
  })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: { status: 'available', approvals: { missing: 0, changesRequested: true } }
  })
})

test('unreadable rules return unavailable instead of an empty list', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })

  // 1. CLI / permission failure on GraphQL request
  f.setRequirements(new GitHubError('Resource not accessible by integration'))
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: { status: 'unavailable' }
  })

  // 2. Partial GraphQL error payload
  f.setRequirements({
    data: { repository: { pullRequest: null } },
    errors: [{ type: 'FORBIDDEN', message: 'Forbidden' }]
  })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: { status: 'unavailable' }
  })

  // 3. Check returned with isRequired: null (no permission to read branch rules)
  f.setRequirements({
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    reviewDecision: null,
    checksUrl: 'https://github.com/octocat/repo/pull/42/checks',
    baseRef: { refUpdateRule: null, rules: { nodes: [] } },
    latestOpinionatedReviews: { nodes: [] },
    statusCheckRollup: {
      contexts: {
        nodes: [
          {
            __typename: 'CheckRun',
            name: 'ci',
            status: 'COMPLETED',
            conclusion: 'FAILURE',
            detailsUrl: null,
            url: null,
            isRequired: null
          }
        ]
      }
    }
  })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: { status: 'unavailable' }
  })

  // 4. Non-draft PR reported as BLOCKED with no explained requirement
  f.setRequirements({
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    reviewDecision: null,
    checksUrl: null,
    baseRef: { refUpdateRule: null, rules: { nodes: [] } },
    latestOpinionatedReviews: { nodes: [] },
    statusCheckRollup: null
  })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: { status: 'unavailable' }
  })

  // 5. Draft PR reported as BLOCKED without rules is still available (empty checks, not unavailable)
  f.setPr({ ...f.remotePr(), draft: true, mergeable_state: 'draft' })
  f.setRequirements({
    isDraft: true,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    reviewDecision: null,
    checksUrl: null,
    baseRef: { refUpdateRule: null, rules: { nodes: [] } },
    latestOpinionatedReviews: { nodes: [] },
    statusCheckRollup: null
  })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: {
      status: 'available',
      required: [],
      optional: [],
      approvals: { missing: 0, changesRequested: false },
      conflicts: false
    }
  })
})

test('optional checks do not block manual merge, and closed PRs or Project checks do not read requirements', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'unstable' })
  f.setRequirements({
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'UNSTABLE',
    reviewDecision: 'APPROVED',
    checksUrl: 'https://github.com/octocat/repo/pull/42/checks',
    baseRef: { refUpdateRule: null, rules: { nodes: [] } },
    latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }] },
    statusCheckRollup: {
      contexts: {
        nodes: [
          {
            __typename: 'CheckRun',
            name: 'optional-e2e',
            status: 'COMPLETED',
            conclusion: 'FAILURE',
            detailsUrl: 'https://github.com/octocat/repo/actions/runs/9',
            url: null,
            isRequired: false
          }
        ]
      }
    }
  })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })

  const api = jest.spyOn(f.client, 'api')
  expect(await f.service.request({ action: 'syncProject', projectId: f.projectId })).toEqual({
    ok: true
  })
  expect(api.mock.calls.map(([path]) => path)).toEqual(['graphql'])
  expect(String((api.mock.calls[0][2] as { query: string }).query)).not.toContain(
    'statusCheckRollup'
  )

  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    requirements: {
      status: 'available',
      required: [],
      optional: [{ name: 'optional-e2e', result: 'failed' }]
    }
  })
  expect(
    await f.service.request({
      action: 'mergePullRequest',
      ...context,
      method: 'squash',
      headCommit: f.head
    })
  ).toMatchObject({ ok: true, pullRequest: { state: 'merged' } })

  api.mockClear()
  const merged = await f.service.request({ action: 'syncWorkItem', ...context })
  expect(merged).toMatchObject({ ok: true, pullRequest: { state: 'merged' } })
  expect(merged.ok && merged.requirements).toBeUndefined()
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/repos/octocat/repo/pulls/42'])
})
