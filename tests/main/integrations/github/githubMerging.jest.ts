import { createWorkItemTimelineEntry } from '../../../../src/shared/workItems/workItemTimeline'
import { randomUUID } from 'node:crypto'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { getWorkItemLifecycle } from '../../../../src/shared/workItems/workItemLifecycle'
import {
  createGitHubService as createService,
  createGitHubTestContext,
  type GitHubFixture
} from './githubFixture'

const { fixture, options } = createGitHubTestContext(
  'Reviewed\n<!-- cubit-review-changes: none -->'
)

async function timelineTypes(f: GitHubFixture, count: number): Promise<string[]> {
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  return state.value.workItems[0].timeline.slice(-count).map(({ type }) => type)
}

test('Merge uses GitHub’s message without agent credits, pins the head, and completes the Work Item', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const merge = {
    action: 'mergePullRequest' as const,
    ...context,
    method: 'squash' as const,
    headCommit: f.head
  }
  expect(await f.service.request(merge)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Branch protection')
  })
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'clean' })
  expect(await f.service.request({ ...merge, headCommit: 'b'.repeat(40) })).toMatchObject({
    ok: false,
    error: expect.stringContaining('changed')
  })
  expect(await f.service.request(merge)).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' }
  })
  expect(f.writes.find(({ path }) => path.endsWith('/merge'))).toEqual({
    path: '/repos/octocat/repo/pulls/42/merge',
    method: 'PUT',
    body: {
      merge_method: 'squash',
      sha: f.head,
      commit_title: 'Feature (#42)',
      commit_message: '* implementation\n\nCo-authored-by: Alice <alice@example.com>'
    }
  })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
})

test('a merge completes the Work Item once although GitHub still reports the PR as open', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const open = { ...f.remotePr(), draft: false, mergeable_state: 'clean' }
  f.setPr(open)
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const api = f.client.api.bind(f.client)
  jest.spyOn(f.client, 'api').mockImplementation(async (path, schema, body, method) => {
    const reply = await api(path, schema, body, method)
    if (path.endsWith('/merge')) f.setPr(open)
    return reply
  })
  expect(
    await f.service.request({
      action: 'mergePullRequest',
      ...context,
      method: 'squash',
      headCommit: f.head
    })
  ).toMatchObject({ ok: true, pullRequest: { state: 'merged' } })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' }
  })
  f.setPr({ ...open, state: 'closed', merged_at: new Date().toISOString() })
  await f.service.request({ action: 'syncWorkItem', ...context })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
})

test('a Project check finds merges with one request for all open PRs and records them once', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const request = { action: 'syncProject', projectId: f.projectId } as const
  const api = jest.spyOn(f.client, 'api')
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect(api).not.toHaveBeenCalled()

  f.setPr({ ...f.remotePr(), draft: false })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  // Further cards with an open pull request.
  const others = [43, 44].map((number) => ({ id: randomUUID(), number }))
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: [
        ...state.workItems,
        ...others.map(({ id }) => ({ ...state.workItems[0], id, workspace: null }))
      ]
    }
  }))
  await f.store.update((state) => {
    const link = state.workItems[f.workItemId]
    const added = others.map(({ id, number }) => [
      id,
      { ...link, number, cached: { ...link.cached!, number } }
    ])
    return { ...state, workItems: { ...state.workItems, ...Object.fromEntries(added) } }
  })
  api.mockClear()
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect(api.mock.calls.map(([path]) => path)).toEqual(['graphql'])

  // Closing and reopening does not end the checks.
  f.setPr({ ...f.remotePr(), draft: false, state: 'closed' })
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect((await f.store.read()).workItems[f.workItemId].cached?.state).toBe('closed')

  f.setPr({ ...f.remotePr(), draft: false, state: 'closed', merged_at: new Date().toISOString() })
  await Promise.all([f.service.request(request), f.service.request(request)])
  await f.service.request(request)
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  const { timeline } = state.value.workItems.find(({ id }) => id === f.workItemId)!
  expect(getWorkItemLifecycle(timeline)).toBe('completed')
  expect(timeline.filter(({ type }) => type === 'task_completed')).toHaveLength(1)
})

test('a Project check uses a partial answer and says when recording a merge failed', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const request = { action: 'syncProject', projectId: f.projectId } as const
  f.setPr({ ...f.remotePr(), draft: false })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const merged = { state: 'closed', merged_at: new Date().toISOString() }
  // GitHub CLI fails when GitHub cannot resolve one of the pull requests, but prints the others.
  const api = f.client.api.bind(f.client)
  const answer = (repository: unknown): void => {
    jest.spyOn(f.client, 'api').mockImplementation(async (path, schema, body, method) => {
      if (path !== 'graphql') return api(path, schema, body, method)
      throw new GitHubError('Could not resolve to a PullRequest', 'failed', {
        output: JSON.stringify({ data: { repository } })
      })
    })
  }
  answer(null)
  expect(await f.service.request(request)).toEqual({
    ok: false,
    error: 'Could not resolve to a PullRequest'
  })
  answer({ pr42: { number: 42, state: 'MERGED' }, pr43: null })
  f.setPr({ ...f.remotePr(), ...merged, head: { ref: 'renamed', sha: f.head, repo: { id: 5 } } })
  expect(await f.service.request(request)).toEqual({
    ok: false,
    error: expect.stringContaining('does not belong')
  })
  f.setPr({ ...f.remotePr(), ...merged })
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
})

test('a Project check tells the views only when the state of a pull request changed', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const changed = jest.fn()
  const service = createService(f, options, changed)
  const request = { action: 'syncProject', projectId: f.projectId } as const
  f.setPr({ ...f.remotePr(), draft: false })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  expect(await service.request(request)).toEqual({ ok: true })
  // GraphQL already knows about the merge, but reading the pull request still says open.
  jest
    .spyOn(f.client, 'query')
    .mockResolvedValueOnce({ data: { repository: { pr42: { number: 42, state: 'MERGED' } } } })
  expect(await service.request(request)).toEqual({ ok: true })
  expect(changed).not.toHaveBeenCalled()
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  await service.request(request)
  await service.request(request)
  expect(changed).toHaveBeenCalledTimes(1)
})

test('Merge keeps GitHub’s message when credit removal is off and rejects disallowed methods', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const service = createService(f, { ...options, removeCredits: () => false })
  f.setRepository({ allow_rebase_merge: false })
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'unstable' })
  await service.request({ action: 'linkPullRequest', number: 42, ...context })
  const merge = { action: 'mergePullRequest' as const, ...context, headCommit: f.head }
  expect(await service.request({ ...merge, method: 'rebase' })).toMatchObject({
    ok: false,
    error: expect.stringContaining('does not allow')
  })
  expect(await service.request({ ...merge, method: 'merge' })).toMatchObject({ ok: true })
  expect(f.writes.find(({ path }) => path.endsWith('/merge'))?.body).toEqual({
    merge_method: 'merge',
    sha: f.head
  })
  expect(f.writes.some(({ path }) => path === 'graphql')).toBe(false)
})

test('per-PR auto-merge requires repository support and a Review of the current head', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const toggle = { action: 'setAutoMerge' as const, ...context, headCommit: f.head }
  expect(await f.service.request({ ...toggle, enabled: true })).toMatchObject({
    ok: false,
    error: expect.stringContaining('Allow auto-merge')
  })
  f.setRepository({ allow_auto_merge: true })
  const unreviewed = 'c'.repeat(40)
  f.setPr({
    ...f.remotePr(),
    draft: false,
    mergeable_state: 'blocked',
    head: { ref: 'cubit/feature', sha: unreviewed, repo: { id: 5 } }
  })
  expect(
    await f.service.request({ ...toggle, enabled: true, headCommit: unreviewed })
  ).toMatchObject({ ok: false, error: expect.stringContaining('successful Review') })
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    merge: { autoMergeAllowed: true, defaultMethod: 'squash', reviewedCommit: f.head }
  })
  expect(await f.service.request({ ...toggle, enabled: true })).toMatchObject({
    ok: true,
    pullRequest: { autoMerge: true }
  })
  expect(await f.service.request({ ...toggle, enabled: false })).toMatchObject({
    ok: true,
    pullRequest: { autoMerge: false }
  })
  expect(await timelineTypes(f, 2)).toEqual([
    'pull_request_auto_merge_enabled',
    'pull_request_auto_merge_disabled'
  ])
  f.refuseAutoMerge()
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'clean' })
  expect(await f.service.request({ ...toggle, enabled: true })).toMatchObject({
    ok: false,
    error: 'Pull request is in clean status'
  })
  expect(f.writes.some(({ path }) => path.endsWith('/merge'))).toBe(false)
})

test('Project auto-merge is enabled on reviewed PRs, PR bodies lose agent credits, and GitHub cancellation is recorded', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const bind = {
    action: 'bind',
    projectId: f.projectId,
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: true
  } as const
  expect(await f.service.request(bind)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Allow auto-merge')
  })
  f.setRepository({ allow_auto_merge: true })
  expect(await f.service.request(bind)).toMatchObject({
    ok: true,
    binding: { autoMerge: true, mergeMethod: 'squash' }
  })
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  expect(
    await f.service.request({
      action: 'createPullRequest',
      ...context,
      approval: preview.preview.approval,
      baseBranch: 'main',
      title: 'Feature',
      body: 'Description\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)',
      draft: false
    })
  ).toMatchObject({ ok: true, pullRequest: { autoMerge: true } })
  expect(f.writes.find(({ path }) => path.endsWith('/pulls'))?.body.body).toBe('Description')
  f.setPr({ ...f.remotePr(), draft: false, auto_merge: null })
  await f.service.request({ action: 'syncWorkItem', ...context })
  expect(await timelineTypes(f, 3)).toEqual([
    'pull_request_created',
    'pull_request_auto_merge_enabled',
    'pull_request_auto_merge_disabled'
  ])
})

test('a PR that cannot be merged automatically is created with an explanation', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setRepository({ allow_auto_merge: true })
  await f.service.request({
    action: 'bind',
    projectId: f.projectId,
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: true,
    pushTimeoutMinutes: 2
  })
  f.refuseAutoMerge()
  const api = f.client.api.bind(f.client)
  let interrupted = false
  jest.spyOn(f.client, 'api').mockImplementation(async (path, schema, body, method) => {
    if (!interrupted && path.endsWith('/pulls/42')) {
      interrupted = true
      throw new GitHubError('Connection lost')
    }
    return api(path, schema, body, method)
  })
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok) throw new Error('Missing preview')
  expect(
    await f.service.request({
      action: 'createPullRequest',
      ...context,
      approval: preview.preview.approval,
      baseBranch: 'main',
      title: 'Feature',
      body: '',
      draft: false
    })
  ).toMatchObject({
    ok: true,
    pullRequest: { state: 'open', autoMerge: false },
    message: 'Auto-merge was not enabled. Pull request is in clean status'
  })
  const restarted = createService(f, options)
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'clean' })
  expect(await restarted.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    merge: {
      autoMergeReason: 'Not merged automatically. This branch has no required checks or reviewers.'
    }
  })
  f.refuseAutoMerge('Insufficient permissions')
  expect(
    await restarted.request({
      action: 'setAutoMerge',
      ...context,
      headCommit: f.head,
      enabled: true
    })
  ).toMatchObject({
    message: 'Auto-merge was not enabled. Insufficient permissions',
    pullRequest: { state: 'open' }
  })
  expect(f.writes.some(({ path }) => path.endsWith('/merge'))).toBe(false)
  f.setPr({
    ...f.remotePr(),
    draft: false,
    mergeable_state: 'clean',
    base: { ref: 'dev', repo: { id: 5 } }
  })
  const refreshed = await restarted.request({ action: 'syncWorkItem', ...context })
  if (!refreshed.ok) throw new Error(refreshed.error)
  expect(refreshed.merge?.autoMergeReason).toBeUndefined()
})

test.each([
  ['draft', 'Drafts are not merged automatically.'],
  ['failed', 'A final check failed'],
  ['changes', 'Changes needed'],
  ['missing', 'No verdict'],
  ['override', 'override'],
  ['skipped', 'without Review'],
  ['changed', 'reviewed commit']
])('sync explains why Project auto-merge skipped a PR (%s)', async (scenario, reason) => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setRepository({ allow_auto_merge: true })
  await f.service.request({
    action: 'bind',
    projectId: f.projectId,
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: true
  })
  const check = { id: randomUUID(), name: 'Build', script: 'pnpm build' }
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        reviewRuns: scenario === 'skipped' ? [] : item.reviewRuns,
        timeline: item.timeline.flatMap((entry) => {
          if (entry.type !== 'review_prepared') return [entry]
          if (scenario === 'skipped') return []
          if (scenario === 'failed')
            return [
              createWorkItemTimelineEntry({
                type: 'checks_started',
                description: 'Build',
                payload: [check]
              }),
              createWorkItemTimelineEntry({
                type: 'checks_complete',
                description: 'Stopped',
                payload: { successful: 0, failed: 1, cancelled: 0 }
              }),
              entry
            ]
          return [
            {
              ...entry,
              payload: {
                ...entry.payload,
                override: scenario === 'override',
                output:
                  scenario === 'missing'
                    ? 'No marker'
                    : scenario === 'changes'
                      ? '<!-- cubit-review-changes: required -->'
                      : entry.payload.output
              }
            }
          ]
        })
      }))
    }
  }))
  const pr = f.remotePr()
  f.setPr({
    ...pr,
    draft: scenario === 'draft',
    ...(scenario === 'changed'
      ? { head: { ref: 'cubit/feature', sha: 'c'.repeat(40), repo: { id: 5 } } }
      : {})
  })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    merge: { autoMergeReason: expect.stringContaining(reason) }
  })
})

test('a later Review of the same commit cannot authorize a PR opened with assistance off', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const saved = await f.persistence.load()
  if (!saved.ok) throw new Error('Missing state')
  const reviewed = saved.value.workItems[0]
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: [
        {
          ...reviewed,
          assistanceMode: false,
          reviewRuns: [],
          timeline: reviewed.timeline.filter((entry) => entry.type !== 'review_prepared')
        }
      ]
    }
  }))
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok) throw new Error(preview.error)
  expect(
    await f.service.request({
      action: 'createPullRequest',
      ...context,
      approval: preview.preview.approval,
      baseBranch: 'main',
      title: 'Feature',
      body: '',
      draft: false
    })
  ).toMatchObject({ ok: true })
  await f.persistence.update((state) => ({ ok: true, value: { ...state, workItems: [reviewed] } }))
  f.setRepository({ allow_auto_merge: true })
  expect(
    await f.service.request({
      action: 'setAutoMerge',
      ...context,
      headCommit: f.head,
      enabled: true
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('successful Review') })
})
