import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Preferences } from '../../../../src/shared/settings'
import { getWorkItemLifecycle } from '../../../../src/shared/workItems/workItemLifecycle'
import { githubReplySchema } from '../../../../src/shared/integrations/github/contracts'
import {
  createGitHubService as createService,
  createGitHubTestContext,
  githubAccount as account
} from './githubFixture'

const { fixture, options, summarize } = createGitHubTestContext()

test('concurrent publication readiness checks do not start summary agents or cache empty descriptions', async () => {
  const f = await fixture()
  const request = {
    action: 'preview',
    projectId: f.projectId,
    workItemId: f.workItemId,
    metadataOnly: true
  } as const
  const replies = await Promise.all([f.service.request(request), f.service.request(request)])
  for (const reply of replies)
    expect(reply).toMatchObject({ ok: true, preview: { body: '', commits: [{ hash: f.head }] } })
  expect(summarize).not.toHaveBeenCalled()
  const preview = await f.service.request({ ...request, metadataOnly: undefined })
  expect(preview).toMatchObject({
    ok: true,
    preview: { body: expect.stringContaining('Implemented the requested feature.') }
  })
  expect(summarize).toHaveBeenCalledTimes(1)
  const busy = createService(f, {
    ...options,
    runActive: () => true
  })
  expect(await busy.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Wait for active implementation')
  })
})

test('accepted Work Item publishes, creates a draft PR, recovers a timeout, and deduplicates retries', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  expect(preview.ok && preview.preview?.commits.map(({ title }) => title)).toContain(
    'implementation'
  )
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  expect(summarize).toHaveBeenCalledWith(
    expect.objectContaining({ implementation: 'Feature implemented', review: 'Reviewed' })
  )
  expect(preview.preview.body).toContain('Implemented the requested feature.')
  expect(preview.preview.body).toContain('Reviewed compliance and fulfillment.')
  expect(preview.preview.body).not.toContain('Feature implemented')
  expect(preview.preview.commits).toEqual([
    {
      hash: f.head,
      title: 'implementation',
      files: [{ path: 'example.txt', added: 1, removed: 1 }]
    }
  ])
  expect(preview.preview.defaultTargetBranch).toBe('main')
  const approval = preview.preview.approval
  expect(await f.service.request({ action: 'publish', ...context, approval })).toMatchObject({
    ok: true
  })
  expect(f.push).toHaveBeenCalledWith(f.cwd, approval)
  f.timeoutCreation()
  const create = {
    action: 'createPullRequest' as const,
    baseBranch: 'main',
    ...context,
    approval,
    title: 'Feature',
    body: 'Description',
    draft: true
  }
  const reply = await f.service.request(create)
  expect(githubReplySchema(create).parse(reply)).toMatchObject({
    ok: true,
    pullRequest: { number: 42, draft: true }
  })
  expect(await f.service.request(create)).toMatchObject({ ok: true, pullRequest: { number: 42 } })
  expect(summarize).toHaveBeenCalledTimes(1)
  expect(f.postCount()).toBe(1)
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' }
  })
  f.failRead()
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: false,
    pullRequest: { number: 42, state: 'merged' }
  })
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  const item = state.value.workItems[0]
  expect(item.timeline.slice(-4).map(({ type }) => type)).toEqual([
    'changes_pushed_to_github',
    'pull_request_created',
    'pull_request_merged',
    'task_completed'
  ])
  expect(getWorkItemLifecycle(item.timeline)).toBe('completed')
})

test('publication rejects dirty changes, unaccepted commits, wrong accounts, and mismatched Project IDs', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  await writeFile(join(f.cwd, 'example.txt'), 'unaccepted')
  expect(
    await f.service.request({ action: 'publish', ...context, approval: preview.preview.approval })
  ).toMatchObject({ ok: false, error: expect.stringContaining('changed since acceptance') })
  await f.git(f.cwd, 'add', '.')
  await f.git(
    f.cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'unaccepted'
  )
  expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({ ok: false })
  f.switchAccount(2)
  await f.service.request({ action: 'account' })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: false,
    error: expect.stringContaining('another GitHub account')
  })
  expect(
    await f.service.request({ action: 'syncWorkItem', ...context, projectId: randomUUID() })
  ).toMatchObject({ ok: false })
  expect(f.push).not.toHaveBeenCalled()
})

test('explicit linking rejects PRs for another repository or branch', async () => {
  const f = await fixture()
  f.setPr({ ...f.remotePr(), head: { ref: 'other', sha: f.head, repo: { id: 5 } } })
  expect(
    await f.service.request({
      action: 'linkPullRequest',
      projectId: f.projectId,
      workItemId: f.workItemId,
      number: 42
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('does not belong') })
  expect((await f.store.read()).workItems[f.workItemId]).toBeUndefined()
})

test('PR discovery reads the latest pull requests without linking and marks only matching task branches linkable', async () => {
  const f = await fixture()
  const matching = f.remotePr()
  const pullRequests = [
    matching,
    { ...matching, number: 43, head: { ref: 'other', sha: f.head, repo: { id: 5 } } },
    {
      ...matching,
      number: 44,
      state: 'closed',
      merged_at: '2026-01-01T00:00:00Z',
      head: { ref: 'cubit/feature', sha: f.head, repo: { id: 9 } }
    }
  ]
  const read = f.client.api.bind(f.client)
  const list = jest
    .spyOn(f.client, 'api')
    .mockImplementation(async (path, ...rest) =>
      path.includes('/pulls?') ? pullRequests : read(path, ...rest)
    )
  const paginate = jest.spyOn(f.client, 'paginate')
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const before = await f.store.read()
  expect(await f.service.request({ action: 'pullRequests', ...context })).toMatchObject({
    ok: true,
    pullRequests: [
      { number: 42, title: 'Feature', headBranch: 'cubit/feature', state: 'open', linkable: true },
      { number: 43, headBranch: 'other', linkable: false },
      { number: 44, state: 'merged', linkable: false }
    ]
  })
  expect(list).toHaveBeenCalledWith(
    '/repos/octocat/repo/pulls?state=all&sort=updated&direction=desc&per_page=100',
    expect.anything()
  )
  expect(paginate).not.toHaveBeenCalled()
  expect(await f.store.read()).toEqual(before)
  expect(f.push).not.toHaveBeenCalled()
  list.mockRestore()
  f.switchAccount(2)
  await f.service.request({ action: 'account' })
  const denied = jest.spyOn(f.client, 'api')
  expect(await f.service.request({ action: 'pullRequests', ...context })).toMatchObject({
    ok: false
  })
  expect(denied).not.toHaveBeenCalled()
})

test('PR discovery finds the pull request of the task branch behind many newer ones', async () => {
  const f = await fixture()
  const matching = f.remotePr()
  const newer = Array.from({ length: 100 }, (_, index) => ({
    ...matching,
    number: 100 + index,
    head: { ref: `other-${index}`, sha: f.head, repo: { id: 5 } }
  }))
  const read = f.client.api.bind(f.client)
  const api = jest
    .spyOn(f.client, 'api')
    .mockImplementation(async (path, ...rest) =>
      path.includes('/pulls?')
        ? path.includes('head=octocat%3Acubit%2Ffeature')
          ? [matching]
          : newer
        : read(path, ...rest)
    )
  const reply = await f.service.request({
    action: 'pullRequests',
    projectId: f.projectId,
    workItemId: f.workItemId
  })
  if (!reply.ok) throw new Error(reply.error)
  expect(reply.pullRequests).toHaveLength(101)
  expect(reply.pullRequests.filter(({ linkable }) => linkable)).toMatchObject([{ number: 42 }])
  expect(api.mock.calls.filter(([path]) => path.includes('/pulls?'))).toHaveLength(2)
})

test('PR discovery reports an empty repository and preserves failures for retry', async () => {
  const f = await fixture()
  const request = { action: 'pullRequests', projectId: f.projectId, workItemId: f.workItemId }
  expect(await f.service.request(request)).toEqual({ ok: true, pullRequests: [] })
  f.failRead()
  expect(await f.service.request(request)).toMatchObject({
    ok: false,
    error: 'GitHub request failed'
  })
  expect(f.push).not.toHaveBeenCalled()
})

test('a changed remote invalidates an existing publication preview', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  await f.git(f.cwd, 'remote', 'set-url', 'origin', 'https://github.com/octocat/other.git')
  expect(
    await f.service.request({ action: 'publish', ...context, approval: preview.preview.approval })
  ).toMatchObject({ ok: false, error: expect.stringContaining('push remote changed') })
  expect(f.push).not.toHaveBeenCalled()
})

test('a disconnected Work Item displays setup guidance while preserving its local branch', async () => {
  const f = await fixture()
  await f.service.request({ action: 'unbind', projectId: f.projectId })
  expect(
    await f.service.request({
      action: 'syncWorkItem',
      projectId: f.projectId,
      workItemId: f.workItemId
    })
  ).toMatchObject({
    ok: true,
    connected: false,
    branch: 'cubit/feature',
    pullRequest: null,
    message: expect.stringContaining('settings')
  })
})

test('a changed repository binding invalidates approval and publication locks account changes', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  await f.store.update((state) => ({
    ...state,
    projects: {
      ...state.projects,
      [f.projectId]: { ...state.projects[f.projectId], baseBranch: 'develop' }
    }
  }))
  expect(
    await f.service.request({ action: 'publish', ...context, approval: preview.preview.approval })
  ).toMatchObject({ ok: false, error: expect.stringContaining('details changed') })
  expect(f.push).not.toHaveBeenCalled()
  await f.store.update((state) => ({
    ...state,
    projects: { ...state.projects, [f.projectId]: preview.preview!.approval.binding }
  }))
  let finish!: () => void
  let started!: () => void
  const pushing = new Promise<void>((resolve) => {
    started = resolve
  })
  f.push.mockImplementation(() => {
    started()
    return new Promise<void>((resolve) => {
      finish = resolve
    })
  })
  const publication = f.service.request({
    action: 'publish',
    ...context,
    approval: preview.preview.approval
  })
  await pushing
  expect(await f.service.request({ action: 'unbind', projectId: f.projectId })).toMatchObject({
    ok: false,
    error: expect.stringContaining('action is running')
  })
  finish()
  expect(await publication).toMatchObject({ ok: true })
  expect((await f.store.read()).projects[f.projectId].accountId).toBe(account.id)
})

test('PR creation uses a per-request target, validates it, and leaves Project settings unchanged', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  const create = {
    action: 'createPullRequest' as const,
    ...context,
    approval: preview.preview.approval,
    baseBranch: 'release/next',
    title: 'Feature',
    body: 'Description',
    draft: true
  }
  expect(await f.service.request({ ...create, baseBranch: create.approval.branch })).toMatchObject({
    ok: false,
    error: expect.stringContaining('different')
  })
  const api = jest.spyOn(f.client, 'api')
  expect(await f.service.request(create)).toMatchObject({ ok: true })
  expect(api).toHaveBeenCalledWith(
    '/repos/octocat/repo/pulls',
    expect.anything(),
    expect.objectContaining({ base: 'release/next' })
  )
  expect((await f.store.read()).projects[f.projectId].baseBranch).toBe('main')
})

test('preview uses the preferred target and falls back to the Project default without a source branch', async () => {
  const f = await fixture()
  expect((await f.projects.request({ action: 'state' })).workItems[0].workspace?.sourceBranch).toBe(
    'main'
  )
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  for (const sourceBranch of ['release/next', undefined]) {
    await f.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          workspace: { ...item.workspace!, sourceBranch }
        }))
      }
    }))
    expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({
      ok: true,
      preview: { defaultTargetBranch: 'main' }
    })
    let preference: Preferences['github.pullRequestTarget'] = 'project-default'
    const service = createService(f, {
      ...options,
      pullRequestTarget: () => preference
    })
    for (const mode of ['project-default', 'work-item-source', 'project-default'] as const) {
      preference = mode
      expect(await service.request({ action: 'preview', ...context })).toMatchObject({
        ok: true,
        preview: {
          defaultTargetBranch: mode === 'work-item-source' ? (sourceBranch ?? 'main') : 'main'
        }
      })
    }
  }
})
