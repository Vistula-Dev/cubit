import { GitHubClient } from '../../../../src/main/integrations/github/GitHubClient'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { getWorkItemLifecycle } from '../../../../src/shared/workItems/workItemLifecycle'
import { createGitHubService as createService, createGitHubTestContext } from './githubFixture'

const { fixture, options } = createGitHubTestContext()

test('a merged pull request does not complete local delivery, but does after switching to GitHub', async () => {
  const f = await fixture()
  const request = {
    action: 'syncWorkItem',
    projectId: f.projectId,
    workItemId: f.workItemId
  } as const
  expect(
    (
      await f.projects.request({
        action: 'edit',
        projectId: f.projectId,
        delivery: 'local',
        base: { delivery: 'github' }
      })
    ).ok
  ).toBe(true)
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  expect((await f.service.request(request)).ok).toBe(true)
  let state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(getWorkItemLifecycle(state.value.workItems[0].timeline)).toBe('review')
  expect(
    (
      await f.projects.request({
        action: 'edit',
        projectId: f.projectId,
        delivery: 'github',
        base: { delivery: 'local' }
      })
    ).ok
  ).toBe(true)
  expect((await f.service.request(request)).ok).toBe(true)
  state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(getWorkItemLifecycle(state.value.workItems[0].timeline)).toBe('completed')
})

test('PR observations record draft, review, closure and merge once across refreshes and restarts', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr(f.remotePr())
  expect(
    await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  ).toMatchObject({ ok: true })
  const service = createService(f, options)
  const refresh = async (): Promise<void> => {
    const replies = await Promise.all([
      service.request({ action: 'syncWorkItem', ...context }),
      service.request({ action: 'syncWorkItem', ...context })
    ])
    expect(replies.every((reply) => reply.ok)).toBe(true)
  }
  await refresh()
  const changed = jest.fn()
  f.persistence.onSaved((state, previous) => {
    if (state.workItems !== previous.workItems) changed(state)
  })
  for (const draft of [false, true, false]) {
    f.setPr({ ...f.remotePr(), draft })
    await refresh()
  }
  f.setPr({ ...f.remotePr(), draft: false, state: 'closed' })
  await refresh()
  let state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(getWorkItemLifecycle(state.value.workItems[0].timeline)).toBe('review')
  f.setPr({ ...f.remotePr(), draft: false, state: 'closed', merged_at: new Date().toISOString() })
  await refresh()
  await f.service.request({ action: 'syncWorkItem', ...context })
  state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(state.value.workItems[0].timeline.slice(-7).map(({ type }) => type)).toEqual([
    'pull_request_created',
    'pull_request_ready_for_review',
    'pull_request_moved_to_draft',
    'pull_request_ready_for_review',
    'pull_request_closed',
    'pull_request_merged',
    'task_completed'
  ])
  expect(getWorkItemLifecycle(state.value.workItems[0].timeline)).toBe('completed')
  expect(changed).toHaveBeenCalledTimes(5)
  expect(getWorkItemLifecycle(changed.mock.lastCall![0].workItems[0].timeline)).toBe('completed')
})

test('discovering an already merged PR completes the task without duplicate events', async () => {
  const f = await fixture()
  const request = { action: 'syncWorkItem', projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(state.value.workItems[0].timeline.slice(-3).map(({ type }) => type)).toEqual([
    'pull_request_created',
    'pull_request_merged',
    'task_completed'
  ])
})

test('failed pushes do not record publication and repeated pushes of the same SHA record it once', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  const request = { action: 'publish', ...context, approval: preview.preview.approval }
  f.push.mockRejectedValueOnce(new Error('push rejected'))
  expect(await f.service.request(request)).toMatchObject({ ok: false })
  let state = await f.persistence.load()
  expect(state.ok && state.value.workItems[0].timeline.at(-1)?.type).toBe('review_prepared')
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(
    state.value.workItems[0].timeline.filter(({ type }) => type === 'changes_pushed_to_github')
  ).toHaveLength(1)
})

test('publication requires matching timestamps between the prepared event and Review result', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: item.timeline.map((entry) =>
          entry.type === 'review_prepared'
            ? { ...entry, timestamp: new Date(Date.parse(entry.timestamp) + 1).toISOString() }
            : entry
        )
      }))
    }
  }))
  expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({
    ok: false,
    reviewRequired: true,
    error: expect.stringContaining('Prepare the completed Review')
  })
})

test('publication requires a prepared Review for the current Review Run', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: item.timeline.filter(({ type }) => type !== 'review_prepared')
      }))
    }
  }))
  expect(
    await f.service.request({ action: 'preview', projectId: f.projectId, workItemId: f.workItemId })
  ).toMatchObject({ ok: false, error: expect.stringContaining('Prepare the completed Review') })
  expect(f.push).not.toHaveBeenCalled()
})

test.each(['missing', 'failed'] as const)(
  'explicit review override permits a PR with %s review and preserves acceptance',
  async (reviewStatus) => {
    const f = await fixture()
    const context = { projectId: f.projectId, workItemId: f.workItemId }
    await f.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: [],
        workItems: state.workItems.map((item) => ({
          ...item,
          reviewRuns:
            reviewStatus === 'missing'
              ? []
              : item.reviewRuns.map((run) => ({ ...run, status: 'failed' as const })),
          timeline: item.timeline.filter(({ type }) => type !== 'review_prepared')
        }))
      }
    }))
    expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({
      ok: false,
      reviewRequired: true
    })
    const preview = await f.service.request({ action: 'preview', ...context, skipReview: true })
    if (!preview.ok || !preview.preview) throw new Error('Missing override preview')
    expect(preview.preview.approval.skipReview).toBe(true)
    expect(preview.preview.body).toContain(
      'Opened without a successful review by explicit user confirmation.'
    )
    const create = {
      action: 'createPullRequest',
      ...context,
      approval: preview.preview.approval,
      baseBranch: 'main',
      title: 'Unreviewed feature',
      body: preview.preview.body,
      draft: true
    } as const
    const regularApproval = { ...create.approval }
    delete regularApproval.skipReview
    expect(await f.service.request({ ...create, approval: regularApproval })).toMatchObject({
      ok: false,
      reviewRequired: true
    })
    expect(f.postCount()).toBe(0)
    expect(await f.service.request(create)).toMatchObject({ ok: true, pullRequest: { number: 42 } })
    expect(f.push).not.toHaveBeenCalled()
    await f.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          timeline: item.timeline.filter(({ type }) => type !== 'implementation_accepted')
        }))
      }
    }))
    expect(
      await f.service.request({ action: 'preview', ...context, skipReview: true })
    ).toMatchObject({ ok: false })
  }
)

test('review override pushes an unpublished branch, but not unaccepted local edits', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const request = { action: 'preview', ...context, skipReview: true } as const
  const original = f.client.api.bind(f.client)
  jest.spyOn(f.client, 'api').mockImplementation((path, schema, body) => {
    if (path.includes('/git/ref/heads/') && !f.push.mock.calls.length)
      return Promise.reject(new GitHubError('Not found'))
    return original(path, schema, body)
  })
  const preview = await f.service.request(request)
  if (!preview.ok) throw new Error(preview.error)
  const { approval } = preview.preview
  await writeFile(join(f.cwd, 'unaccepted.txt'), 'Unaccepted edits')
  expect(await f.service.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('branch has changed since acceptance')
  })
  expect(await f.service.request({ action: 'publish', ...context, approval })).toMatchObject({
    ok: false
  })
  expect(f.push).not.toHaveBeenCalled()
  await rm(join(f.cwd, 'unaccepted.txt'))
  expect(await f.service.request({ action: 'publish', ...context, approval })).toMatchObject({
    ok: true
  })
  expect(f.push).toHaveBeenCalledWith(f.cwd, approval)
  const create = {
    action: 'createPullRequest',
    ...context,
    approval,
    baseBranch: 'main',
    title: 'Unreviewed feature',
    body: '',
    draft: true
  } as const
  expect(await f.service.request(create)).toMatchObject({ ok: true, pullRequest: { number: 42 } })
  expect(f.postCount()).toBe(1)
})

test.each(['offline', 'signed-out', 'another account', 'changed repository'] as const)(
  'a restart while %s preserves the last successful observation',
  async (reason) => {
    const f = await fixture()
    f.setPr(f.remotePr())
    const request = {
      action: 'syncWorkItem',
      projectId: f.projectId,
      workItemId: f.workItemId
    } as const
    const first = await f.service.request(request)
    if (!first.ok || !first.pullRequest) throw new Error('Expected a linked pull request')
    const client = new GitHubClient(async (args) => {
      if (reason === 'offline' || reason === 'signed-out') throw new GitHubError(reason, reason)
      if (args[5] === '/user')
        return JSON.stringify({
          id: reason === 'another account' ? 99 : 1,
          login: 'alex',
          avatar_url: 'https://avatars.githubusercontent.com/u/1'
        })
      return JSON.stringify({ ...f.remotePr(), base: { ref: 'main', repo: { id: 99 } } })
    })
    const restarted = createService({ ...f, client }, options)
    expect(await restarted.request(request)).toMatchObject({
      ok: false,
      pullRequest: first.pullRequest
    })
    expect(await f.service.request(request)).toMatchObject({
      ok: true,
      pullRequest: { number: 42 }
    })
  }
)
