import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestStage } from '../../../../src/main/integrations/taskSources/suggestStage.ts'

const task = {
  vendor: 'clickup',
  id: '86a1',
  url: 'https://app.clickup.com/t/86a1',
  status: 'done'
} as const
const binding = { owner: 'org', repository: 'app', repositoryId: 7, baseBranch: 'main' }
const pr = {
  number: 42,
  title: 'Login',
  body: 'CU-86a1',
  html_url: 'https://github.com/org/app/pull/42',
  state: 'open',
  merged_at: null
}
test('Review links the matching open PR and keeps the external status as evidence', async () => {
  const result = await suggestStage(task, async () => binding, {
    api: async (_path, schema) => schema.parse([pr, { ...pr, number: 43, body: 'CU-86a10' }]),
    branches: async () => []
  })
  assert.equal(result.stage, 'Review')
  assert.deepEqual(result.pullRequests, [
    { number: 42, title: 'Login', url: pr.html_url, state: 'open' }
  ])
  assert.equal(result.status, 'done')
})
test('only pushed branches ahead of the target with an exact ID count', async () => {
  const result = await suggestStage(task, async () => binding, {
    branches: async () => ['main', 'feature/CU-86a1-login', 'CU-86a10', 'old/86a1'],
    api: async (path, schema) =>
      schema.parse(
        path.includes('/pulls?') ? [] : { ahead_by: path.includes('old%2F86a1') ? 0 : 3 }
      )
  })
  assert.equal(result.stage, 'In progress')
  assert.deepEqual(result.branches, [
    {
      name: 'feature/CU-86a1-login',
      commits: 3,
      url: 'https://github.com/org/app/tree/feature/CU-86a1-login'
    }
  ])
})

const issue = {
  ...task,
  vendor: 'github',
  id: '7_17',
  url: 'https://github.com/org/app/issues/17'
} as const
function github(bodies: string[]): Parameters<typeof suggestStage>[2] {
  return {
    api: async <T>(_path: string, schema: import('zod').ZodType<T>) =>
      schema.parse(
        bodies.map((body, index) => ({
          ...pr,
          number: index + 1,
          state: 'closed',
          merged_at: '2026-01-01',
          body
        }))
      ),
    branches: async () => []
  }
}
test('a merged PR suggests Done for exact issue links or local closing references', async () => {
  const result = await suggestStage(
    issue,
    async () => binding,
    github(['fixes #17', issue.url, 'see #17', 'closes #170', issue.url + '0'])
  )
  assert.equal(result.stage, 'Done')
  assert.equal(result.pullRequests.length, 2)
})
test('unrelated work and external status alone leave the task in Backlog', async () => {
  const result = await suggestStage(
    issue,
    async () => ({ ...binding, repositoryId: 8 }),
    github(['resolves #17'])
  )
  assert.equal(result.stage, 'Backlog')
})
test('missing connection reports uncertainty and keeps the status', async () => {
  const result = await suggestStage(
    task,
    async () => {
      throw Error()
    },
    github([])
  )
  assert.equal(result.stage, null)
  assert.match(result.unchecked.join(), /GitHub/)
  assert.equal(result.status, 'done')
})
test('a failed branch check preserves a matching task link', async () => {
  const result = await suggestStage(task, async () => binding, {
    ...github([task.url]),
    branches: async () => {
      throw Error()
    }
  })
  assert.equal(result.pullRequests.length, 1)
  assert.match(result.unchecked.join(), /branches/)
})

test('a later page failure preserves open PRs and reports incomplete results', async () => {
  const result = await suggestStage(task, async () => binding, {
    branches: async () => [],
    api: async (path, schema) => {
      if (!path.endsWith('&page=1')) throw Error()
      return schema.parse(
        Array.from({ length: 100 }, (_, i) => ({
          ...pr,
          number: i + 1,
          body: i === 0 ? 'CU-86a1' : ''
        }))
      )
    }
  })
  assert.equal(result.stage, 'Review')
  assert.equal(result.pullRequests.length, 1)
  assert.match(result.unchecked.join(), /pull requests/)
})
