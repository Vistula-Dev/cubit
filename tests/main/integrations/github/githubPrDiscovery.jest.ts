import type { Preferences } from '../../../../src/shared/settings'
import { createGitHubService as createService, createGitHubTestContext } from './githubFixture'

const { fixture, options } = createGitHubTestContext()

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
      preferences: () => ({ ...options.preferences(), 'github.pullRequestTarget': preference })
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
