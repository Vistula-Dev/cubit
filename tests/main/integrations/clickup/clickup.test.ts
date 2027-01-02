import { ProjectService } from '../../../../src/main/projects/ProjectService.ts'
import {
  isTemporary,
  TaskSourceError
} from '../../../../src/main/integrations/taskSources/TaskSourceError.ts'
import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ClickUpClient } from '../../../../src/main/integrations/clickup/ClickUpClient.ts'
import type { ClickUpTask } from '../../../../src/main/integrations/clickup/clickUpTask.ts'
import { ClickUpCredentials } from '../../../../src/main/integrations/clickup/ClickUpCredentials.ts'
import { ClickUpService } from '../../../../src/main/integrations/clickup/ClickUpService.ts'
import { hasTaskProgress } from '../../../../src/main/integrations/taskSources/TaskSourceService.ts'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService.ts'
import { getWorkItemLifecycle } from '../../../../src/shared/workItems/workItemLifecycle.ts'
import {
  createWorkItemTimelineEntry,
  type TaskProgressUpdateEntry,
  type TaskPullRequestCommentEntry
} from '../../../../src/shared/workItems/workItemTimeline.ts'
import {
  taskPRReference,
  type TaskSourceBinding,
  type TaskSourceList
} from '../../../../src/shared/integrations/taskSources/externalTask.ts'
import { clickUpRequestSchema } from '../../../../src/shared/integrations/clickup/contracts.ts'
import { projectRequestSchema } from '../../../../src/shared/projects.ts'
import { savedState } from '../../../support/persistence.ts'
import { refreshTasks } from '../../../support/taskSources.ts'
import { refused } from '../../../support/refused.ts'
import { waitFor } from '../../../support/waitFor.ts'

const encryption = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value.split('').reverse().join('')),
  decryptString: (value: Buffer) => value.toString().split('').reverse().join('')
}
function task(id = 'abc123'): ClickUpTask {
  return {
    id,
    name: 'Assigned task',
    description: 'Plain text',
    markdown_description: '**Markdown**',
    status: { status: 'open' },
    assignees: [{ id: 7, username: 'Me' }],
    priority: { priority: 'high' },
    due_date: null,
    list: { id: '100' }
  }
}
async function fixture(): Promise<{
  directory: string
  persistence: PersistenceService
  credentials: ClickUpCredentials
  client: ClickUpClient
  service: ClickUpService
  projectId: string
  remote: {
    task: ClickUpTask
    assigned: boolean
    fail: boolean
    offline: boolean
    requests: string[]
    failStatusUpdate: boolean
    loseUpdateAnswer: boolean
    onTaskRead: (() => Promise<void>) | null
    failComment: boolean
    rateLimitUpdates: number
    rateLimitComments: number
    updates: unknown[]
    comments: { id: string; date: string; comment_text: string }[]
    commentTimeout: boolean
  }
}> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-clickup-'))
  const persistence = new PersistenceService(directory)
  const credentials = new ClickUpCredentials(directory, encryption)
  await credentials.save('pk_secret_test', { id: 7, name: 'Me' })
  const projectId = randomUUID()
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: [
        {
          id: projectId,
          name: 'App',
          description: '',
          color: 'theme',
          repositoryLocation: directory,
          checks: [],
          commitInstructions: '',
          branchInstructions: '',
          overrides: {},
          taskSource: {
            vendor: 'clickup',
            accountId: 7,
            lists: [
              { id: '100', name: 'List', statuses: ['open', 'building', 'done'], mappings: {} },
              {
                id: '101',
                name: 'Other list',
                statuses: ['open', 'building', 'done'],
                mappings: {}
              }
            ],
            commentFallback: false
          }
        }
      ]
    }
  }))
  const remote = {
    task: task(),
    assigned: true,
    fail: false,
    offline: false,
    requests: [] as string[],
    failStatusUpdate: false,
    loseUpdateAnswer: false,
    onTaskRead: null as (() => Promise<void>) | null,
    failComment: false,
    rateLimitUpdates: 0,
    rateLimitComments: 0,
    updates: [] as unknown[],
    comments: [] as { id: string; date: string; comment_text: string }[],
    commentTimeout: false
  }
  const fetcher: typeof fetch = async (url, options) => {
    if (remote.fail) return new Response('{}', { status: 403 })
    const path = new URL(String(url)).pathname
    remote.requests.push(`${options?.method ?? 'GET'} ${path}`)
    if (remote.offline) throw new Error('offline')
    let body: unknown
    if (path.endsWith('/user')) body = { user: { id: 7, username: 'Me' } }
    else if (/\/list\/\d+\/task$/.test(path))
      body = { tasks: remote.assigned ? [remote.task] : [], last_page: true }
    else if (/\/list\/\d+$/.test(path))
      body = {
        id: path.split('/').at(-1),
        name: 'List',
        statuses: [{ status: 'open' }, { status: 'building' }, { status: 'done' }]
      }
    else if (path.endsWith('/comment')) {
      if (options?.method === 'POST') {
        if (remote.rateLimitComments > 0) {
          remote.rateLimitComments--
          return new Response('{}', {
            status: 429,
            headers: { 'X-RateLimit-Reset': String((Date.now() + 60_000) / 1000) }
          })
        }
        if (remote.failComment) return new Response('{}', { status: 403 })
        const input = JSON.parse(String(options.body)) as { comment_text: string }
        remote.comments.push({
          id: String(remote.comments.length + 1),
          date: String(Date.now()),
          comment_text: input.comment_text
        })
        if (remote.commentTimeout) throw new Error('Timed out after server saved')
        body = { id: 1 }
      } else body = { comments: remote.comments }
    } else if (path.includes('/task/')) {
      if (options?.method === 'PUT') {
        if (remote.rateLimitUpdates > 0) {
          remote.rateLimitUpdates--
          return new Response('{}', {
            status: 429,
            headers: { 'X-RateLimit-Reset': String((Date.now() + 60_000) / 1000) }
          })
        }
        if (remote.failStatusUpdate) return new Response('{}', { status: 500 })
        const update = JSON.parse(String(options.body)) as {
          name?: string
          markdown_content?: string
          status?: string
        }
        remote.updates.push(update)
        if (update.name !== undefined) remote.task.name = update.name
        if (update.markdown_content !== undefined)
          remote.task.markdown_description = update.markdown_content
        if (update.status !== undefined) remote.task.status = { status: update.status }
        if (remote.loseUpdateAnswer) throw new Error('Timed out after server saved')
      } else {
        const interrupt = remote.onTaskRead
        remote.onTaskRead = null
        await interrupt?.()
      }
      body = remote.task
    } else throw new Error(`Unexpected test request ${path}`)
    return new Response(JSON.stringify(body), { status: 200 })
  }
  const client = new ClickUpClient(() => credentials.token(), fetcher)
  const service = new ClickUpService(
    persistence,
    credentials,
    client,
    () => {},
    async () => 'https://github.com/example/app/pull/1'
  )
  cleanup.push(async () => {
    await service.close()
    const target = resolve(directory)
    assert.ok(
      target.startsWith(resolve(tmpdir()) + '\\') || target.startsWith(resolve(tmpdir()) + '/')
    )
    assert.ok(target.includes('cubit-clickup-'))
    await rm(target, { recursive: true, force: true })
  })
  const preview = await service.request({
    action: 'previewLink',
    projectId,
    taskId: remote.task.id
  })
  assert.ok(preview.ok && preview.linkPreview)
  assert.ok((await service.request({ action: 'link', preview: preview.linkPreview })).ok)
  return { directory, persistence, credentials, client, service, projectId, remote }
}

test('assigned tasks import once across Lists, simultaneous refreshes, and restart', async () => {
  const f = await fixture()
  await Promise.all([refreshTasks(f.service), refreshTasks(f.service)])
  assert.equal((await savedState(f.persistence)).workItems.length, 1)
  const item = (await savedState(f.persistence)).workItems[0]
  assert.equal(item.description, '**Markdown**')
  assert.equal(item.timeline.length, 1)
  const restarted = new ClickUpService(f.persistence, f.credentials, f.client)
  cleanup.push(() => restarted.close())
  await refreshTasks(restarted)
  assert.equal((await savedState(f.persistence)).workItems[0].id, item.id)
})

test('confirmed unassignment preserves reviewed imported tasks and their accepted scope', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  assert.equal((await f.service.request({ action: 'state' })).ok, true)
  f.remote.assigned = false
  f.remote.task.assignees = []
  await refreshTasks(f.service)
  assert.equal((await savedState(f.persistence)).workItems.length, 1)
  assert.equal((await savedState(f.persistence)).workItems[0].description, '**Markdown**')
})

test('progress survives reassignment and requires a decision before execution', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  await f.service.prepareTaskForExecution(id)
  f.remote.assigned = false
  f.remote.task.assignees = [{ id: 9, username: 'Other' }]
  await refreshTasks(f.service)
  assert.ok((await savedState(f.persistence)).workItems[0].externalTask?.notice)
  await assert.rejects(f.service.prepareTaskForExecution(id), /Resolve/)
  assert.equal(
    (await f.service.request({ action: 'resolve', workItemId: id, resolution: 'keep' })).ok,
    true
  )
  await f.service.prepareTaskForExecution(id)
  t.mock.timers.tick(30_000)
  f.remote.task.assignees = [{ id: 10 }]
  await assert.rejects(f.service.prepareTaskForExecution(id), /Resolve/)
})

test('follow-up Turns reuse a recent check, but never one that failed or a local warning', async (t) => {
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  const read = t.mock.method(f.client, 'task')
  const calls = (): number => read.mock.callCount()
  f.remote.fail = true
  await assert.rejects(f.service.prepareTaskForExecution(id))
  f.remote.fail = false
  await refreshTasks(f.service)
  const before = calls()
  await Promise.all([f.service.prepareTaskForExecution(id), f.service.prepareTaskForExecution(id)])
  await f.service.prepareTaskForExecution(id)
  assert.equal(calls(), before + 1)

  f.remote.assigned = false
  f.remote.task.assignees = [{ id: 9, username: 'Other' }]
  await refreshTasks(f.service)
  await assert.rejects(f.service.prepareTaskForExecution(id), /Resolve/)
  assert.equal((await f.service.request({ action: 'disconnect' })).ok, true)
  await assert.rejects(f.service.prepareTaskForExecution(id), /Reconnect/)
})

test('execution rechecks assignment before the next explicit refresh', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  f.remote.task.assignees = []
  await assert.rejects(f.service.prepareTaskForExecution(id))
  assert.equal((await savedState(f.persistence)).workItems.length, 1)
})

test('authentication errors never infer deletion and block starting an agent', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  f.remote.fail = true
  await assert.rejects(refreshTasks(f.service))
  assert.equal((await savedState(f.persistence)).workItems.length, 1)
  await assert.rejects(f.service.prepareTaskForExecution(id))
  assert.equal(
    (await savedState(f.persistence)).workItems[0].externalTask?.availability,
    'unavailable'
  )
})

test('content edits detect remote conflicts and update only changed fields', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const item = (await savedState(f.persistence)).workItems[0]
  const command = {
    action: 'edit',
    association: {
      taskId: item.externalTask!.id,
      accountId: item.externalTask!.accountId,
      listId: item.externalTask!.listId
    },
    workItemId: item.id,
    baseline: { name: item.name, description: item.description, status: item.externalTask!.status },
    name: 'Changed title',
    description: item.description
  }
  f.remote.task.name = 'Someone else changed it'
  const conflict = await f.service.request(command)
  refused(conflict, /This task changed in ClickUp/)
  assert.equal(f.remote.updates.length, 0)
  await f.service.request({ action: 'discardEdit', workItemId: item.id })
  const result = await f.service.request({
    ...command,
    baseline: {
      name: f.remote.task.name,
      description: item.description,
      status: item.externalTask!.status
    }
  })
  assert.equal(result.ok, true)
  assert.deepEqual(f.remote.updates, [{ name: 'Changed title' }])
  assert.equal((await savedState(f.persistence)).workItems[0].description, '**Markdown**')
})

test('one upload validates and saves content and status together, retaining remote conflicts', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const item = (await savedState(f.persistence)).workItems[0]
  const command = {
    action: 'edit',
    association: {
      taskId: item.externalTask!.id,
      accountId: item.externalTask!.accountId,
      listId: item.externalTask!.listId
    },
    workItemId: item.id,
    baseline: { name: item.name, description: item.description, status: item.externalTask!.status },
    name: 'New title',
    description: '**New content**',
    status: 'building'
  }
  const invalid = await f.service.request({ ...command, status: 'missing' })
  refused(invalid, /Refresh Project List settings and choose an available status/)
  assert.equal(f.remote.updates.length, 0)
  await f.service.request({ action: 'discardEdit', workItemId: item.id })
  assert.equal((await f.service.request(command)).ok, true)
  assert.deepEqual(f.remote.updates, [
    { name: 'New title', markdown_content: '**New content**', status: 'building' }
  ])
  const statusOnly = {
    ...command,
    baseline: { name: command.name, description: command.description, status: 'building' },
    status: 'done'
  }
  f.remote.task.status = { status: 'open' }
  refused(await f.service.request(statusOnly), /This task changed in ClickUp/)
  assert.equal(f.remote.updates.length, 1)
  await f.service.request({ action: 'discardEdit', workItemId: item.id })
  assert.equal(
    (
      await f.service.request({
        ...statusOnly,
        baseline: { ...statusOnly.baseline, status: 'open' }
      })
    ).ok,
    true
  )
  assert.deepEqual(f.remote.updates[1], { status: 'done' })
})

test('stage mappings block manual status uploads but allow content edits', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: {
          ...project.taskSource!,
          lists: project.taskSource!.lists.map((list) => ({
            ...list,
            mappings: { implementing: 'building' }
          }))
        }
      })),
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: [
          ...item.timeline,
          createWorkItemTimelineEntry({
            type: 'moved_to_implementing',
            description: 'Implementing.'
          })
        ]
      }))
    }
  }))
  const item = (await savedState(f.persistence)).workItems[0]
  const command = {
    action: 'edit',
    association: {
      taskId: item.externalTask!.id,
      accountId: item.externalTask!.accountId,
      listId: item.externalTask!.listId
    },
    workItemId: item.id,
    baseline: { name: item.name, description: item.description, status: item.externalTask!.status },
    name: 'New title',
    description: item.description
  }
  const blocked = await f.service.request({ ...command, status: 'done' })
  refused(blocked, /controlled by the mapping/)
  assert.equal(f.remote.updates.length, 0)
  await f.service.request({ action: 'discardEdit', workItemId: item.id })
  assert.equal((await f.service.request(command)).ok, true)
  assert.deepEqual(f.remote.updates, [{ name: 'New title' }])
})

test('status mappings write externally without advancing the local lifecycle', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: {
          ...project.taskSource!,
          lists: project.taskSource!.lists.map((list) => ({
            ...list,
            mappings: { implementing: 'building' }
          }))
        }
      }))
    }
  }))
  await refreshTasks(f.service)
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: [
          ...item.timeline,
          createWorkItemTimelineEntry({
            type: 'moved_to_implementing',
            description: 'Implementation started.'
          })
        ]
      }))
    }
  }))
  await refreshTasks(f.service)
  assert.deepEqual(f.remote.updates, [{ status: 'building' }])
  f.remote.task.status = { status: 'done' }
  await refreshTasks(f.service)
  const item = (await savedState(f.persistence)).workItems[0]
  assert.equal(getWorkItemLifecycle(item.timeline, item.implementationRuns), 'implementing')
  const updates = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  assert.equal(updates.length, 1)
  assert.deepEqual(updates[0].payload, {
    service: 'clickup',
    task: { id: 'abc123', name: 'Assigned task', url: 'https://app.clickup.com/t/abc123' },
    field: 'status',
    stage: 'implementing',
    previousValue: 'open',
    nextValue: 'building',
    result: 'sent',
    reason: null,
    retryAt: null,
    autoRetry: 'none'
  })
  assert.equal(item.externalTask?.status, 'done')
  assert.equal(f.remote.updates.length, 1)
})

test('archiving a linked Work Item on the board leaves ClickUp unchanged', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const [before] = (await savedState(f.persistence)).workItems
  const projects = new ProjectService(f.persistence)
  assert.ok((await projects.request({ action: 'archiveWorkItem', workItemId: before.id })).ok)
  await refreshTasks(f.service)
  const [after] = (await savedState(f.persistence)).workItems
  assert.ok(after.archivedAt)
  assert.deepEqual(after.externalTask, before.externalTask)
  assert.deepEqual(f.remote.updates, [])
  assert.ok((await projects.request({ action: 'restoreWorkItem', workItemId: before.id })).ok)
  assert.deepEqual((await savedState(f.persistence)).workItems, [before])
})

test('archiving preserves history and does not reimport the assigned task', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  assert.equal(
    (await f.service.request({ action: 'resolve', workItemId: id, resolution: 'archive' })).ok,
    true
  )
  await refreshTasks(f.service)
  assert.equal((await savedState(f.persistence)).workItems.length, 1)
  assert.ok((await savedState(f.persistence)).workItems[0].archivedAt)
  await assert.rejects(f.service.prepareTaskForExecution(id), /Resolve/)
})

test('disconnect preserves links and blocks execution and outbound writes', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  assert.equal((await f.service.request({ action: 'disconnect' })).ok, true)
  await assert.rejects(f.service.prepareTaskForExecution(id), /Reconnect/)
  assert.equal((await savedState(f.persistence)).workItems.length, 1)
  assert.equal(f.remote.updates.length, 0)
})

test('native references match exact task IDs and preserve user content', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const external = (await savedState(f.persistence)).workItems[0].externalTask
  assert.equal(taskPRReference(undefined, 'Body'), 'Body')
  assert.equal(taskPRReference(external, 'Body'), 'Body\n\nClickUp: CU-abc123')
  assert.equal(taskPRReference(external, 'CU-abc123'), 'CU-abc123')
  assert.equal(taskPRReference(external, 'CU-abc1234'), 'CU-abc1234\n\nClickUp: CU-abc123')
})

test('fallback reconciles a comment saved before a timeout without duplicate posting', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: { ...project.taskSource!, commentFallback: true }
      }))
    }
  }))
  f.remote.commentTimeout = true
  await assert.rejects(refreshTasks(f.service))
  assert.equal(f.remote.comments.length, 1)
  f.remote.commentTimeout = false
  await refreshTasks(f.service)
  assert.equal(f.remote.comments.length, 1)
  assert.equal((await savedState(f.persistence)).workItems[0].externalTask?.postedPRs.length, 1)
})

test('credentials are encrypted and absent from renderer replies; plaintext backends rejected', async () => {
  const f = await fixture()
  const saved = await readFile(
    join(f.directory, 'integrations', 'clickup', 'credentials.json'),
    'utf8'
  )
  assert.equal(saved.includes('pk_secret_test'), false)
  assert.equal(
    JSON.stringify(await f.service.request({ action: 'state' })).includes('pk_secret_test'),
    false
  )
  const insecure = new ClickUpCredentials(f.directory, {
    ...encryption,
    getSelectedStorageBackend: () => 'basic_text'
  })
  await assert.rejects(insecure.save('secret', { id: 7, name: 'Me' }), /encryption/)
})

test('the token is decrypted once until the credentials are saved again', async () => {
  const f = await fixture()
  let decrypted = 0
  const credentials = new ClickUpCredentials(f.directory, {
    ...encryption,
    decryptString: (value) => {
      decrypted++
      return encryption.decryptString(value)
    }
  })
  assert.deepEqual(await Promise.all([credentials.token(), credentials.token()]), [
    'pk_secret_test',
    'pk_secret_test'
  ])
  // The file is not read again either.
  const file = join(f.directory, 'integrations', 'clickup', 'credentials.json')
  const saved = await readFile(file, 'utf8')
  await writeFile(file, '{broken')
  assert.equal(await credentials.token(), 'pk_secret_test')
  assert.equal((await credentials.read()).account?.id, 7)
  assert.equal(decrypted, 1)

  await writeFile(file, saved)
  await credentials.save('replacement', { id: 9, name: 'Other' })
  assert.equal(await credentials.token(), 'replacement')
  assert.equal((await credentials.read()).account?.id, 9)
  assert.equal(decrypted, 2)
  await credentials.save(null, null)
  await assert.rejects(credentials.token(), /Connect ClickUp/)
})

test('content with the connected credential is never sent', async () => {
  const client = new ClickUpClient(
    async () => 'secret',
    async () => assert.fail('The request must not be sent.')
  )
  await assert.rejects(
    client.api('task/1/comment', z.unknown(), { comment_text: 'token: secret' }),
    /Remove the connected credential/
  )
})

test('rate limits apply to manual requests and automatic requests through one client budget', async () => {
  let calls = 0
  let now = 1_000_000
  const client = new ClickUpClient(
    async () => 'secret',
    async () => {
      calls++
      return new Response('{}', {
        status: 429,
        headers: { 'X-RateLimit-Reset': String((now + 120_000) / 1000) }
      })
    },
    () => now
  )
  await assert.rejects(client.api('user', z.unknown()), { message: /rate limit/, code: 'pending' })
  assert.equal(client.retryAt, now + 120_000)
  await assert.rejects(client.api('user', z.unknown()), /budget/)
  assert.equal(calls, 1)
  now += 120_001
  await assert.rejects(client.api('user', z.unknown()), /rate limit/)
  assert.equal(calls, 2)
})

test('strict boundaries reject external-link injection and arbitrary vendor commands', () => {
  assert.equal(clickUpRequestSchema.safeParse({ action: 'exec', command: 'whoami' }).success, false)
  assert.equal(
    clickUpRequestSchema.safeParse({ action: 'lists', ids: ['../../user'] }).success,
    false
  )
  assert.equal(
    projectRequestSchema.safeParse({
      action: 'editWorkItem',
      workItemId: randomUUID(),
      name: 'A',
      description: '',
      assistanceMode: true,
      base: {},
      externalTask: {}
    }).success,
    false
  )
})

test('large discoveries resume after a budget pause instead of restarting at page zero', async () => {
  let now = 1_000_000
  const pages: number[] = []
  const client = new ClickUpClient(
    async () => 'secret',
    async (url) => {
      const page = Number(new URL(String(url)).searchParams.get('page'))
      pages.push(page)
      return new Response(
        JSON.stringify({
          tasks: Array.from({ length: page === 60 ? 1 : 100 }, () => task(`page${page}`)),
          last_page: page === 60
        })
      )
    },
    () => now
  )
  await assert.rejects(client.assigned(['100'], 7), /budget/)
  assert.equal(pages.length, 60)
  now += 61_000
  const tasks = await client.assigned(['100'], 7)
  assert.equal(tasks.size, 61)
  assert.deepEqual(
    pages,
    Array.from({ length: 61 }, (_, index) => index)
  )
})

test('a failed page never returns an incomplete discovery and discards stale progress', async () => {
  let fail = true
  const pages: number[] = []
  const client = new ClickUpClient(
    async () => 'secret',
    async (url) => {
      const page = Number(new URL(String(url)).searchParams.get('page'))
      pages.push(page)
      if (page === 1 && fail) return new Response('{}', { status: 403 })
      return new Response(
        JSON.stringify({
          tasks: page === 0 ? Array.from({ length: 100 }, () => task()) : [],
          last_page: page === 1
        })
      )
    }
  )
  await assert.rejects(client.assigned(['100'], 7), /denied/)
  fail = false
  assert.equal((await client.assigned(['100'], 7)).size, 1)
  assert.deepEqual(pages, [0, 1, 0, 1])
})

test('cross-Project tasks require an explicit route, retain it, and cannot bypass it with Keep', async () => {
  const f = await fixture()
  const secondId = randomUUID()
  await f.persistence.update((state) => {
    const first = state.projects[0]
    return {
      ok: true,
      value: {
        ...state,
        projects: [
          { ...first, taskSource: { ...first.taskSource!, lists: [first.taskSource!.lists[0]] } },
          {
            ...first,
            id: secondId,
            name: 'Other Project',
            taskSource: { ...first.taskSource!, lists: [first.taskSource!.lists[1]] }
          }
        ]
      }
    }
  })
  await refreshTasks(f.service)
  const item = (await savedState(f.persistence)).workItems[0]
  assert.equal(item.externalTask?.availability, 'conflict')
  assert.equal(
    (await f.service.request({ action: 'resolve', workItemId: item.id, resolution: 'keep' })).ok,
    false
  )
  assert.equal(
    (await f.service.request({ action: 'route', workItemId: item.id, projectId: secondId })).ok,
    true
  )
  await refreshTasks(f.service)
  const routed = (await savedState(f.persistence)).workItems[0]
  assert.equal(routed.projectId, secondId)
  assert.equal(routed.externalTask?.listId, '101')
  assert.equal(routed.externalTask?.notice, null)
  assert.equal((await savedState(f.persistence)).workItems.length, 1)
})

test('switching authenticated account does not duplicate task identity or retarget its history', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  await f.credentials.save('second-token', { id: 9, name: 'Other' })
  f.remote.task.assignees = [{ id: 9 }]
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: { ...project.taskSource!, accountId: 9 }
      }))
    }
  }))
  await assert.rejects(refreshTasks(f.service), /identity changed/)
  const items = (await savedState(f.persistence)).workItems
  assert.equal(items.length, 1)
  assert.equal(items[0].id, id)
  assert.equal(items[0].externalTask?.accountId, 7)
  const reply = await f.service.request({ action: 'state' })
  assert.ok(reply.ok && reply.refreshError?.includes('identity changed'))
})

test('saving a draft after reassignment preserves the Work Item and blocks the external write', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const item = (await savedState(f.persistence)).workItems[0]
  f.remote.task.assignees = []
  const result = await f.service.request({
    action: 'edit',
    association: {
      taskId: item.externalTask!.id,
      accountId: item.externalTask!.accountId,
      listId: item.externalTask!.listId
    },
    workItemId: item.id,
    baseline: { name: item.name, description: item.description, status: item.externalTask!.status },
    name: 'My draft',
    description: item.description
  })
  refused(result, /Resolve this task’s ClickUp warning before continuing/)
  assert.equal(f.remote.updates.length, 0)
  assert.equal((await savedState(f.persistence)).workItems[0].id, item.id)
  assert.ok((await savedState(f.persistence)).workItems[0].externalTask?.notice)
})

test('manual status writes revalidate assignment and preserve the user’s task', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const item = (await savedState(f.persistence)).workItems[0]
  f.remote.task.assignees = []
  const result = await f.service.request({
    action: 'edit',
    association: {
      taskId: item.externalTask!.id,
      accountId: item.externalTask!.accountId,
      listId: item.externalTask!.listId
    },
    workItemId: item.id,
    baseline: { name: item.name, description: item.description, status: item.externalTask!.status },
    name: item.name,
    description: item.description,
    status: 'building'
  })
  refused(result, /Resolve this task’s ClickUp warning before continuing/)
  assert.equal(f.remote.updates.length, 0)
  assert.equal((await savedState(f.persistence)).workItems[0].id, item.id)
  assert.ok((await savedState(f.persistence)).workItems[0].externalTask?.notice)
})

test('an active planning estimate cannot be hidden by archiving', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const id = (await savedState(f.persistence)).workItems[0].id
  const target = { providerId: 'codex' as const, modelId: 'test', effort: 'medium' }
  const result = await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: [
          ...item.timeline,
          createWorkItemTimelineEntry({
            type: 'planning_requested',
            description: 'Planning requested.',
            payload: { estimateTarget: target, planningTarget: target }
          })
        ]
      }))
    }
  }))
  assert.equal(result.ok, true)
  assert.equal(
    (await f.service.request({ action: 'resolve', workItemId: id, resolution: 'archive' })).ok,
    false
  )
  assert.equal((await savedState(f.persistence)).workItems[0].archivedAt, undefined)
})

test('unchanged board refresh reconciles all tasks with one state write', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  const writes = mock.method(f.persistence, 'update')
  await refreshTasks(f.service)
  assert.equal(writes.mock.callCount(), 1)
})

test('shutdown rejects new synchronization and drains in-flight work before returning', async () => {
  const f = await fixture()
  await refreshTasks(f.service)
  let release: (() => void) | undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const assigned = f.client.assigned.bind(f.client)
  let entered: (() => void) | undefined
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  mock.method(f.client, 'assigned', async (...args: Parameters<typeof assigned>) => {
    entered!()
    await gate
    return assigned(...args)
  })
  const refresh = refreshTasks(f.service)
  const failed = assert.rejects(refresh, /shutting down/)
  await started
  let closed = false
  const closing = f.service.close().then(() => {
    closed = true
  })
  await Promise.resolve()
  assert.equal(closed, false)
  release!()
  await failed
  await closing
  assert.equal(closed, true)
  refused(
    await f.service.request({ action: 'connect', token: 'other' }),
    /ClickUp synchronization is shutting down/
  )
})

test('progress updates record sent, skipped, and failed, and retry skips what already arrived', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: {
          ...project.taskSource!,
          lists: project.taskSource!.lists.map((list) => ({
            ...list,
            mappings: { review: 'building', completed: 'done' }
          }))
        }
      })),
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: [
          ...item.timeline,
          createWorkItemTimelineEntry({ type: 'moved_to_review', description: 'In review.' })
        ]
      }))
    }
  }))
  await refreshTasks(f.service)
  let item = (await savedState(f.persistence)).workItems[0]
  let entries = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  assert.equal(entries.length, 1)
  assert.equal(entries[0].payload.previousValue, 'open')
  assert.equal(entries[0].payload.nextValue, 'building')
  assert.equal(entries[0].payload.result, 'sent')

  // Move to Completed and fail the ClickUp update.
  f.remote.failStatusUpdate = true
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((workItem) => ({
        ...workItem,
        timeline: [
          ...workItem.timeline,
          createWorkItemTimelineEntry({ type: 'moved_to_complete', description: 'Done.' })
        ]
      }))
    }
  }))
  await assert.rejects(refreshTasks(f.service), /500/)
  item = (await savedState(f.persistence)).workItems[0]
  entries = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  assert.equal(entries.length, 2)
  const failedEntry = entries[1]
  assert.equal(failedEntry.payload.previousValue, 'building')
  assert.equal(failedEntry.payload.nextValue, 'done')
  assert.equal(failedEntry.payload.result, 'failed')
  assert.ok(failedEntry.payload.reason?.includes('500'))

  // The status already arrived remotely before Try again runs.
  f.remote.failStatusUpdate = false
  f.remote.task.status = { status: 'done' }
  const writesBefore = f.remote.updates.length
  const retried = await f.service.request({
    action: 'retryUpdate',
    workItemId: item.id,
    entryId: failedEntry.id
  })
  assert.equal(retried.ok, true)
  assert.equal(f.remote.updates.length, writesBefore)
  item = (await savedState(f.persistence)).workItems[0]
  entries = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  assert.equal(entries.length, 2)
  assert.equal(entries[1].id, failedEntry.id)
  assert.equal(entries[1].payload.result, 'skipped')
  assert.equal(entries[1].payload.previousValue, 'building')
  assert.equal(entries[1].payload.nextValue, 'done')
})

test('lost answer after saving PR comment records Not confirmed and concurrent Try again leaves one comment and Posted', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: { ...project.taskSource!, commentFallback: true }
      }))
    }
  }))
  f.remote.commentTimeout = true
  await assert.rejects(refreshTasks(f.service))
  assert.equal(f.remote.comments.length, 1)
  let item = (await savedState(f.persistence)).workItems[0]
  let comments = item.timeline.filter(
    (entry): entry is TaskPullRequestCommentEntry => entry.type === 'task_pull_request_comment'
  )
  assert.equal(comments.length, 1)
  assert.equal(comments[0].payload.result, 'not_confirmed')
  assert.equal(comments[0].payload.pullRequestUrl, 'https://github.com/example/app/pull/1')
  const entryId = comments[0].id

  // Two windows click Try again concurrently.
  f.remote.commentTimeout = false
  const [first, second] = await Promise.all([
    f.service.request({ action: 'retryUpdate', workItemId: item.id, entryId }),
    f.service.request({ action: 'retryUpdate', workItemId: item.id, entryId })
  ])
  assert.equal(first.ok, true)
  assert.equal(second.ok, true)
  assert.equal(f.remote.comments.length, 1)
  item = (await savedState(f.persistence)).workItems[0]
  comments = item.timeline.filter(
    (entry): entry is TaskPullRequestCommentEntry => entry.type === 'task_pull_request_comment'
  )
  assert.equal(comments.length, 1)
  assert.equal(comments[0].id, entryId)
  assert.equal(comments[0].payload.result, 'posted')
  assert.deepEqual(item.externalTask?.postedPRs, ['https://github.com/example/app/pull/1'])
})

test('status and PR comment record separately so retrying a failed comment does not resend status', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: {
          ...project.taskSource!,
          commentFallback: true,
          lists: project.taskSource!.lists.map((list) => ({
            ...list,
            mappings: { review: 'building' }
          }))
        }
      })),
      workItems: state.workItems.map((workItem) => ({
        ...workItem,
        timeline: [
          ...workItem.timeline,
          createWorkItemTimelineEntry({ type: 'moved_to_review', description: 'In review.' })
        ]
      }))
    }
  }))
  f.remote.failComment = true
  await assert.rejects(refreshTasks(f.service), /access denied/)
  assert.deepEqual(f.remote.updates, [{ status: 'building' }])
  assert.equal(f.remote.comments.length, 0)

  let item = (await savedState(f.persistence)).workItems[0]
  const progress = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  let comments = item.timeline.filter(
    (entry): entry is TaskPullRequestCommentEntry => entry.type === 'task_pull_request_comment'
  )
  assert.equal(progress.length, 1)
  assert.equal(progress[0].payload.result, 'sent')
  assert.equal(comments.length, 1)
  assert.equal(comments[0].payload.result, 'not_posted')
  assert.ok(comments[0].payload.reason?.includes('access denied'))

  f.remote.failComment = false
  const retried = await f.service.request({
    action: 'retryUpdate',
    workItemId: item.id,
    entryId: comments[0].id
  })
  assert.equal(retried.ok, true)
  assert.equal(f.remote.updates.length, 1)
  assert.equal(f.remote.comments.length, 1)
  item = (await savedState(f.persistence)).workItems[0]
  comments = item.timeline.filter(
    (entry): entry is TaskPullRequestCommentEntry => entry.type === 'task_pull_request_comment'
  )
  assert.equal(comments.length, 1)
  assert.equal(comments[0].payload.result, 'posted')
})

test('rate limit stores next possible time across restart and retries once automatically updating the same entry', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_700_000_000_000 })
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: {
          ...project.taskSource!,
          lists: project.taskSource!.lists.map((list) => ({
            ...list,
            mappings: { review: 'building' }
          }))
        }
      })),
      workItems: state.workItems.map((workItem) => ({
        ...workItem,
        timeline: [
          ...workItem.timeline,
          createWorkItemTimelineEntry({ type: 'moved_to_review', description: 'In review.' })
        ]
      }))
    }
  }))
  f.remote.rateLimitUpdates = 1
  await assert.rejects(refreshTasks(f.service), /rate limit/)
  let item = (await savedState(f.persistence)).workItems[0]
  let entries = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  assert.equal(entries.length, 1)
  assert.equal(entries[0].payload.result, 'failed')
  assert.equal(entries[0].payload.autoRetry, 'scheduled')
  assert.ok(entries[0].payload.retryAt)
  const originalId = entries[0].id
  const expectedRetryAt = entries[0].payload.retryAt

  // Simulate restarting Cubit before the retry window opens.
  await f.service.close()
  let notifyRetry!: () => void
  const retried = new Promise<void>((resolve) => {
    notifyRetry = resolve
  })
  const restarted = new ClickUpService(
    f.persistence,
    f.credentials,
    f.client,
    () => notifyRetry(),
    async () => 'https://github.com/example/app/pull/1'
  )
  cleanup.push(() => restarted.close())
  assert.equal((await restarted.request({ action: 'state' })).ok, true)

  // Entries and waiting retry survive the restart.
  item = (await savedState(f.persistence)).workItems[0]
  entries = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  assert.equal(entries.length, 1)
  assert.equal(entries[0].id, originalId)
  assert.equal(entries[0].payload.retryAt, expectedRetryAt)
  assert.equal(entries[0].payload.autoRetry, 'scheduled')

  // Advance past the rate limit window so the single automatic retry runs.
  t.mock.timers.tick(60_001)
  await retried
  item = (await savedState(f.persistence)).workItems[0]
  entries = item.timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
  assert.equal(entries.length, 1)
  assert.equal(entries[0].id, originalId)
  assert.equal(entries[0].payload.result, 'sent')
  assert.equal(entries[0].payload.retryAt, null)
  assert.equal(entries[0].payload.autoRetry, 'attempted')
  assert.deepEqual(f.remote.updates, [{ status: 'building' }])
})

test('rate-limited auto-retry tries only once and does not loop on a second 429', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_700_000_000_000 })
  const f = await fixture()
  await f.service.close()
  let onChanged = (): void => {}
  const service = new ClickUpService(
    f.persistence,
    f.credentials,
    f.client,
    () => onChanged(),
    async () => 'https://github.com/example/app/pull/1'
  )
  cleanup.push(() => service.close())
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: { ...project.taskSource!, commentFallback: true }
      }))
    }
  }))
  f.remote.rateLimitComments = 5
  await assert.rejects(refreshTasks(service), /rate limit/)
  let item = (await savedState(f.persistence)).workItems[0]
  let comments = item.timeline.filter(
    (entry): entry is TaskPullRequestCommentEntry => entry.type === 'task_pull_request_comment'
  )
  assert.equal(comments.length, 1)
  assert.equal(comments[0].payload.result, 'not_posted')
  assert.equal(comments[0].payload.autoRetry, 'scheduled')

  // First (and only) automatic retry hits 429 again.
  const firstAutoRetryDone = new Promise<void>((resolve) => {
    onChanged = resolve
  })
  t.mock.timers.tick(60_001)
  await firstAutoRetryDone
  item = (await savedState(f.persistence)).workItems[0]
  comments = item.timeline.filter(
    (entry): entry is TaskPullRequestCommentEntry => entry.type === 'task_pull_request_comment'
  )
  assert.equal(comments.length, 1)
  assert.equal(comments[0].payload.result, 'not_posted')
  assert.equal(comments[0].payload.autoRetry, 'attempted')
  assert.ok(comments[0].payload.retryAt)
  const remainingAfterFirstAutoRetry = f.remote.rateLimitComments

  // Further ticks do not trigger another automatic retry.
  t.mock.timers.tick(120_000)
  assert.equal((await service.request({ action: 'state' })).ok, true)
  assert.equal(f.remote.rateLimitComments, remainingAfterFirstAutoRetry)
})

test('task update and PR comment timeline entries do not count as progress in hasTaskProgress', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((workItem) => ({
        ...workItem,
        timeline: [
          ...workItem.timeline,
          createWorkItemTimelineEntry({
            type: 'task_progress_updated',
            description: 'ClickUp status for Assigned task (open -> building): sent.',
            payload: {
              service: 'clickup',
              task: {
                id: 'abc123',
                name: 'Assigned task',
                url: 'https://app.clickup.com/t/abc123'
              },
              field: 'status',
              stage: 'review',
              previousValue: 'open',
              nextValue: 'building',
              result: 'sent',
              reason: null,
              retryAt: null,
              autoRetry: 'none'
            }
          }),
          createWorkItemTimelineEntry({
            type: 'task_pull_request_comment',
            description: 'ClickUp pull request comment posted.',
            payload: {
              service: 'clickup',
              task: {
                id: 'abc123',
                name: 'Assigned task',
                url: 'https://app.clickup.com/t/abc123'
              },
              pullRequestUrl: 'https://github.com/example/app/pull/1',
              result: 'posted',
              reason: null,
              retryAt: null,
              autoRetry: 'none'
            }
          })
        ]
      }))
    }
  }))
  const state = await savedState(f.persistence)
  assert.equal(hasTaskProgress(state.workItems[0], state), false)
})

test('a failed update on one Work Item does not stop waiting updates on another Work Item', async () => {
  const f = await fixture()
  const secondTask = task('def456')
  secondTask.name = 'Second task'
  const tasks = new Map<string, ClickUpTask>([
    [f.remote.task.id, f.remote.task],
    [secondTask.id, secondTask]
  ])
  const updates: { id: string; status?: string }[] = []
  const client = new ClickUpClient(
    () => f.credentials.token(),
    async (url, options) => {
      const path = new URL(String(url)).pathname
      let body: unknown
      if (path.endsWith('/user')) body = { user: { id: 7, username: 'Me' } }
      else if (/\/list\/\d+\/task$/.test(path))
        body = { tasks: [...tasks.values()], last_page: true }
      else if (/\/list\/\d+$/.test(path))
        body = {
          id: path.split('/').at(-1),
          name: 'List',
          statuses: [{ status: 'open' }, { status: 'building' }, { status: 'done' }]
        }
      else if (path.includes('/task/')) {
        const id = path.split('/task/')[1].split('?')[0]
        const current = tasks.get(id)!
        if (options?.method === 'PUT') {
          if (id === 'abc123') return new Response('{}', { status: 500 })
          const update = JSON.parse(String(options.body)) as { status?: string }
          updates.push({ id, status: update.status })
          if (update.status !== undefined) current.status = { status: update.status }
        }
        body = current
      } else throw new Error(`Unexpected test request ${path}`)
      return new Response(JSON.stringify(body), { status: 200 })
    }
  )
  await f.service.close()
  const service = new ClickUpService(f.persistence, f.credentials, client)
  cleanup.push(() => service.close())

  const preview = await service.request({
    action: 'previewLink',
    projectId: f.projectId,
    taskId: secondTask.id
  })
  assert.ok(preview.ok && preview.linkPreview)
  assert.ok((await service.request({ action: 'link', preview: preview.linkPreview })).ok)

  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: {
          ...project.taskSource!,
          lists: project.taskSource!.lists.map((list) => ({
            ...list,
            mappings: { review: 'building' }
          }))
        }
      })),
      workItems: state.workItems.map((workItem) => ({
        ...workItem,
        timeline: [
          ...workItem.timeline,
          createWorkItemTimelineEntry({ type: 'moved_to_review', description: 'In review.' })
        ]
      }))
    }
  }))

  await assert.rejects(refreshTasks(service), /500/)
  assert.deepEqual(updates, [{ id: 'def456', status: 'building' }])
  const items = (await savedState(f.persistence)).workItems
  const firstEntry = items
    .find(({ externalTask }) => externalTask?.id === 'abc123')!
    .timeline.find(
      (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
    )
  const secondEntry = items
    .find(({ externalTask }) => externalTask?.id === 'def456')!
    .timeline.find(
      (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
    )
  assert.equal(firstEntry?.payload.result, 'failed')
  assert.equal(secondEntry?.payload.result, 'sent')
})

for (const [result, reason, sent] of [
  ['ECONNREFUSED', 'offline', 'no'],
  ['ENOTFOUND', 'offline', 'no'],
  ['ETIMEDOUT', 'offline', 'unknown'],
  ['ECONNRESET', 'offline', 'unknown'],
  [401, 'signedOut', 'refused'],
  [403, 'denied', 'refused'],
  [404, 'missing', 'refused'],
  [422, 'refused', 'refused'],
  [429, 'limit', 'refused'],
  [500, 'service', 'unknown'],
  [200, 'unreadable', 'unknown']
] as const) {
  test(`ClickUp classifies ${result}`, async () => {
    const client = new ClickUpClient(
      async () => 'secret',
      async () => {
        if (typeof result === 'string')
          throw new TypeError('secret', { cause: Object.assign(new Error(), { code: result }) })
        return new Response('secret', { status: result })
      },
      () => 100000
    )
    await assert.rejects(client.api('user', z.unknown()), (error) => {
      assert.ok(error instanceof TaskSourceError)
      assert.equal(error.reason, reason)
      assert.equal(error.sent, sent)
      assert.equal(error.retryAt, reason === 'limit' ? 160000 : null)
      assert.equal(isTemporary(error), ['limit', 'offline', 'service'].includes(reason))
      assert.equal(error.code, ['limit', 'offline'].includes(reason) ? 'pending' : 'failed')
      assert.doesNotMatch(error.message, /secret/)
      return true
    })
  })
}
test('a failed comment history read leaves the PR comment unsent', async () => {
  const client = new ClickUpClient(
    async () => 'secret',
    async (_url, init) => {
      assert.equal(init?.method, 'GET')
      return new Response(null, { status: 500 })
    }
  )
  await assert.rejects(client.postPR('123', 'https://github.com/example/app/pull/1'), {
    reason: 'service',
    sent: 'no'
  })
})

test('missing ClickUp credential prevents a request', async () => {
  const client = new ClickUpClient(
    async () => '',
    async () => assert.fail()
  )
  await assert.rejects(client.account(), { reason: 'signedOut', sent: 'no' })
})

type Fixture = Awaited<ReturnType<typeof fixture>>

async function mapStages(
  f: Fixture,
  mappings: TaskSourceList['mappings'],
  binding: Partial<TaskSourceBinding> = {}
): Promise<void> {
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        taskSource: {
          ...project.taskSource!,
          ...binding,
          lists: project.taskSource!.lists.map((list) => ({ ...list, mappings }))
        }
      }))
    }
  }))
}

async function moveTo(
  f: Fixture,
  type: 'moved_to_planning' | 'moved_to_implementing' | 'moved_to_review' | 'moved_to_complete'
): Promise<void> {
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: [...item.timeline, createWorkItemTimelineEntry({ type, description: 'Moved.' })]
      }))
    }
  }))
}

/** The recorded status updates. The refused request only waits for everything queued before it. */
async function progressUpdates(f: Fixture): Promise<TaskProgressUpdateEntry[]> {
  await f.service.request({ action: 'answerStageUpdates', projectId: randomUUID(), when: 'stage' })
  return (await savedState(f.persistence)).workItems[0].timeline.filter(
    (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
  )
}

test('a permitted stage change sends one update without a refresh in at most five requests', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building' }, { stageUpdates: 'stage', commentFallback: true })
  f.remote.requests.length = 0
  await moveTo(f, 'moved_to_review')
  await waitFor(() => f.remote.updates.length > 0)
  const updates = await progressUpdates(f)
  assert.deepEqual(f.remote.updates, [{ status: 'building' }])
  assert.deepEqual(
    updates.map(({ payload }) => payload.result),
    ['sent']
  )
  assert.deepEqual(f.remote.requests, [
    'GET /api/v2/user',
    'GET /api/v2/list/100',
    'GET /api/v2/task/abc123',
    'PUT /api/v2/task/abc123',
    'GET /api/v2/task/abc123'
  ])
})

test('without permission an update waits for a refresh, and the answer survives a restart', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building' })
  const waits = async (): Promise<boolean> => {
    const reply = await f.service.request({ action: 'state' })
    assert.ok(reply.ok)
    return reply.projects[0].awaitsStageUpdateAnswer
  }
  assert.equal(await waits(), false)
  f.remote.requests.length = 0
  await moveTo(f, 'moved_to_review')
  assert.deepEqual(await progressUpdates(f), [])
  assert.deepEqual(f.remote.requests, [])
  assert.equal(await waits(), true)

  await refreshTasks(f.service, { workItemId: (await savedState(f.persistence)).workItems[0].id })
  assert.deepEqual(f.remote.updates, [{ status: 'building' }])
  assert.equal(f.remote.requests.length, 5)

  await mapStages(f, { review: 'building', completed: 'done' })
  await moveTo(f, 'moved_to_complete')
  assert.equal(await waits(), true)
  const answer = await f.service.request({
    action: 'answerStageUpdates',
    projectId: f.projectId,
    when: 'refresh'
  })
  assert.ok(answer.ok)
  await f.service.close()
  const restarted = new ClickUpService(f.persistence, f.credentials, f.client)
  cleanup.push(() => restarted.close())
  const reply = await restarted.request({ action: 'state' })
  assert.ok(reply.ok)
  assert.equal(reply.projects[0].awaitsStageUpdateAnswer, false)
  assert.equal(reply.projects[0].binding?.stageUpdates, 'refresh')
  assert.equal(f.remote.updates.length, 1)
})

test('two quick stage changes send only the latest status', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building', completed: 'done' }, { stageUpdates: 'stage' })
  await Promise.all([moveTo(f, 'moved_to_review'), moveTo(f, 'moved_to_complete')])
  await waitFor(() => f.remote.updates.length > 0)
  assert.equal((await progressUpdates(f)).length, 1)
  assert.deepEqual(f.remote.updates, [{ status: 'done' }])
})

test('an update lost offline keeps the stage and Try again in two windows sends it once', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building' }, { stageUpdates: 'stage' })
  f.remote.offline = true
  await moveTo(f, 'moved_to_review')
  const [failed] = await progressUpdates(f)
  assert.equal(failed.payload.result, 'failed')
  const item = (await savedState(f.persistence)).workItems[0]
  assert.equal(getWorkItemLifecycle(item.timeline, item.implementationRuns), 'review')
  assert.match(item.externalTask!.writeError!, /could not be reached/)
  assert.equal(item.externalTask!.availability, 'assigned')

  f.remote.offline = false
  const retry = { action: 'retryUpdate', workItemId: item.id, entryId: failed.id } as const
  const replies = await Promise.all([f.service.request(retry), f.service.request(retry)])
  assert.ok(replies.every(({ ok }) => ok))
  assert.deepEqual(f.remote.updates, [{ status: 'building' }])
  assert.deepEqual(
    (await progressUpdates(f)).map(({ payload }) => payload.result),
    ['sent']
  )
})

test('a failed update gives way to later stages and is sent again when the work returns to it', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building', completed: 'done' }, { stageUpdates: 'stage' })
  f.remote.failStatusUpdate = true
  await moveTo(f, 'moved_to_review')
  await progressUpdates(f)
  await moveTo(f, 'moved_to_complete')
  assert.deepEqual(
    (await progressUpdates(f)).map(({ payload }) => payload.result),
    ['failed', 'failed']
  )
  f.remote.failStatusUpdate = false
  await moveTo(f, 'moved_to_review')
  await progressUpdates(f)
  assert.deepEqual(f.remote.updates, [{ status: 'building' }])
  const { externalTask, timeline } = (await savedState(f.persistence)).workItems[0]
  assert.equal(externalTask!.pendingEdit, undefined)
  assert.equal(externalTask!.writeError, null)
  assert.ok(
    timeline.every(
      (entry) => entry.type !== 'task_progress_updated' || entry.payload.result !== 'failed'
    )
  )
})

test('a failure before writing leaves no warning once a later stage has arrived', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building', completed: 'done' }, { stageUpdates: 'stage' })
  f.remote.offline = true
  await moveTo(f, 'moved_to_review')
  await progressUpdates(f)
  f.remote.offline = false
  await moveTo(f, 'moved_to_complete')
  const updates = await progressUpdates(f)
  assert.deepEqual(
    updates.map(({ payload }) => payload.result),
    ['skipped', 'sent']
  )
  assert.equal((await savedState(f.persistence)).workItems[0].externalTask!.writeError, null)
})

test('an update whose answer was lost is not mistaken for a change by somebody else', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building', completed: 'done' }, { stageUpdates: 'stage' })
  f.remote.loseUpdateAnswer = true
  await moveTo(f, 'moved_to_review')
  assert.equal((await progressUpdates(f))[0].payload.result, 'failed')
  f.remote.loseUpdateAnswer = false
  await moveTo(f, 'moved_to_complete')
  await progressUpdates(f)
  assert.deepEqual(f.remote.updates, [{ status: 'building' }, { status: 'done' }])
})

test('a stage that changes while the task is read still protects a status set in ClickUp', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building', completed: 'building' }, { stageUpdates: 'stage' })
  f.remote.task.status = { status: 'done' }
  f.remote.onTaskRead = () => moveTo(f, 'moved_to_complete')
  await moveTo(f, 'moved_to_review')
  await waitFor(async () => (await progressUpdates(f)).length > 0)
  const updates = await progressUpdates(f)
  assert.deepEqual(
    updates.map(({ payload }) => [payload.stage, payload.result]),
    [['completed', 'failed']]
  )
  assert.deepEqual(f.remote.updates, [])
})

test('a stage change does not overwrite a status that somebody changed in ClickUp', async () => {
  const f = await fixture()
  await mapStages(f, { review: 'building', completed: 'open' }, { stageUpdates: 'stage' })
  f.remote.task.status = { status: 'done' }
  await moveTo(f, 'moved_to_review')
  assert.equal((await progressUpdates(f))[0].payload.result, 'failed')
  // The conflict waits for a decision, also when the work moves on.
  await moveTo(f, 'moved_to_complete')
  await progressUpdates(f)
  assert.deepEqual(f.remote.updates, [])
})
