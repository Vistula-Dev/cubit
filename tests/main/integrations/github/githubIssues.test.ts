import { GitHubIssuesClient } from '../../../../src/main/integrations/github/GitHubIssuesClient.ts'
import {
  GitHubError,
  githubCommandFailure
} from '../../../../src/main/integrations/github/GitHubError.ts'
import { TaskSourceError } from '../../../../src/main/integrations/taskSources/TaskSourceError.ts'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GitHubClient } from '../../../../src/main/integrations/github/GitHubClient.ts'
import { GitHubIssuesService } from '../../../../src/main/integrations/github/GitHubIssuesService.ts'
import type { gitHubRemotes } from '../../../../src/main/repository/git.ts'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService.ts'
import {
  createWorkItemTimelineEntry,
  type TaskProgressUpdateEntry
} from '../../../../src/shared/workItems/workItemTimeline.ts'
import { externalTask } from '../../../../src/main/integrations/taskSources/externalTask.ts'
import {
  taskPRReference,
  externalTaskSchema
} from '../../../../src/shared/integrations/taskSources/externalTask.ts'
import {
  parseIssueReference,
  githubIssuesRequestSchema
} from '../../../../src/shared/integrations/github/issues.ts'
import type {
  GitHubIssuesReply,
  GitHubIssuesRequest
} from '../../../../src/shared/integrations/github/issues.ts'
import { waitFor } from '../../../support/waitFor.ts'
import { refused } from '../../../support/refused.ts'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})
type Snapshot<Action extends GitHubIssuesRequest['action'] = GitHubIssuesRequest['action']> =
  Extract<GitHubIssuesReply<Action>, { ok: true }>
function success<Action extends GitHubIssuesRequest['action']>(
  reply: GitHubIssuesReply<Action>
): Snapshot<Action> {
  assert.ok(reply.ok, reply.ok ? '' : reply.error)
  return reply
}

interface IssueFixture {
  persistence: PersistenceService
  remote: IssueRemote
  request: <Request extends GitHubIssuesRequest>(
    command: Request
  ) => Promise<Snapshot<Request['action']>>
  importIssue: (workItemId?: string) => Promise<Snapshot>
  service: GitHubIssuesService
  restart: () => GitHubIssuesService
  projectId: string
  localId: string
  clickupId: string
}
interface TestIssue {
  number: number
  title: string
  body: string
  html_url: string
  state: string
  assignees: { id: number; login: string }[]
  labels: { name: string }[]
}
interface IssueRemote {
  account: number
  writes: { path: string; body: Record<string, unknown> }[]
  requests: string[]
  failWrites: boolean
  timeout: boolean
  next: number
  issues: Map<number, TestIssue>
  search: TestIssue[]
  moved: boolean
}
async function fixture(): Promise<IssueFixture> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-github-issues-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const persistence = new PersistenceService(directory)
  const projectId = randomUUID(),
    localId = randomUUID(),
    clickupId = randomUUID()
  const issue = {
    number: 1,
    title: 'Fix the button',
    body: 'Reviewed initial scope',
    html_url: 'https://github.com/owner/repo/issues/1',
    state: 'open',
    assignees: [{ id: 7, login: 'me' }],
    labels: [{ name: 'bug' }]
  }
  const remote = {
    account: 7,
    writes: [] as { path: string; body: Record<string, unknown> }[],
    requests: [] as string[],
    failWrites: false,
    timeout: false,
    next: 1,
    issues: new Map([[1, issue]]),
    search: [issue],
    moved: false
  }
  const repository = {
    id: 42,
    name: 'repo',
    owner: { login: 'owner' },
    default_branch: 'main',
    permissions: { push: false }
  }
  const github = new GitHubClient(async (args, input) => {
    assert.equal(args[0], 'api')
    assert.equal(args[args.indexOf('--hostname') + 1], 'github.com')
    const methodIndex = args.indexOf('--method'),
      method = args[methodIndex + 1],
      path = args[methodIndex + 2]
    remote.requests.push(path)
    const parsed = new URL(path, 'https://api.github.com')
    let result: unknown
    if (parsed.pathname === '/user')
      result = { id: remote.account, login: 'me', avatar_url: 'https://github.com/me.png' }
    else if (['/repositories/42', '/repos/owner/repo'].includes(parsed.pathname))
      result = repository
    else if (parsed.pathname === '/repositories/42/labels')
      result = [{ name: 'bug' }, { name: 'planning' }, { name: 'review' }]
    else if (parsed.pathname === '/repositories/42/assignees')
      result = [
        { id: 7, login: 'me' },
        { id: 8, login: 'other' }
      ]
    else if (parsed.pathname === '/search/issues')
      result = {
        total_count: remote.search.length,
        incomplete_results: false,
        items: remote.search.slice(
          (Number(parsed.searchParams.get('page')) - 1) * 30,
          Number(parsed.searchParams.get('page')) * 30
        )
      }
    else if (parsed.pathname === '/repositories/42/issues') {
      if (method === 'POST') {
        const body = JSON.parse(input!)
        remote.writes.push({ path, body })
        if (remote.failWrites) throw new Error('Read-only repository')
        const number = ++remote.next
        const created = {
          ...issue,
          number,
          title: body.title,
          body: body.body,
          html_url: `https://github.com/owner/repo/issues/${number}`,
          assignees: []
        }
        remote.issues.set(number, created)
        if (remote.timeout) throw new Error('Timed out after creating Issue')
        result = created
      } else result = [...remote.issues.values()]
    } else if (/^\/repositories\/42\/issues\/\d+$/.test(parsed.pathname)) {
      const current = remote.issues.get(Number(parsed.pathname.split('/').at(-1)))
      if (!current) throw new Error('Not found')
      if (method === 'PATCH') {
        const body = JSON.parse(input!)
        remote.writes.push({ path, body })
        if (remote.failWrites) throw new Error('Read-only repository')
        if (body.title !== undefined) current.title = body.title
        if (body.body !== undefined) current.body = body.body
        if (body.state !== undefined) current.state = body.state
        if (body.labels !== undefined)
          current.labels = body.labels.map((name: string) => ({ name }))
        if (body.assignees !== undefined)
          current.assignees = body.assignees.map((login: string) => ({
            id: login === 'me' ? 7 : 8,
            login
          }))
      }
      result = remote.moved
        ? { ...current, html_url: 'https://github.com/other/repo/issues/1' }
        : current
    } else throw new Error(`Unexpected API request: ${method} ${path}`)
    return JSON.stringify(args.includes('--slurp') ? [result] : result)
  })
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
          commitInstructions: '',
          branchInstructions: '',
          overrides: {},
          checks: [],
          taskSource: {
            vendor: 'clickup',
            accountId: 7,
            lists: [{ id: '100', name: 'Tasks', statuses: ['open'], mappings: {} }],
            commentFallback: false
          },
          githubIssuesSource: {
            vendor: 'github',
            accountId: 7,
            lists: [
              {
                id: '42',
                name: 'owner/repo',
                statuses: ['bug', 'planning', 'review'],
                mappings: {}
              }
            ],
            commentFallback: false
          }
        }
      ],
      workItems: [localId, clickupId].map((id) => ({
        id,
        projectId,
        name: 'Local work',
        description: 'Accepted local scope',
        ordering: 0,
        assistanceMode: false,
        timeline: [
          createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
        ],
        promotion: null,
        manualPlanningResult: null,
        workspace: null,
        implementationRuns: [],
        reviewRuns: [],
        ...(id === clickupId
          ? {
              externalTask: externalTask(
                {
                  id: '42_1',
                  name: 'ClickUp task',
                  listId: '100',
                  url: 'https://app.clickup.com/t/42_1',
                  description: '',
                  status: 'open',
                  assignees: [],
                  priority: null,
                  dueDate: null
                },
                7,
                'clickup'
              )
            }
          : {})
      }))
    }
  }))
  const remotes: typeof gitHubRemotes = async (_cwd, push) => {
    assert.equal(push, false)
    return [{ name: 'upstream', owner: 'owner', repository: 'repo' }]
  }
  const service = new GitHubIssuesService(persistence, github, () => {}, remotes)
  cleanup.push(() => service.close())
  const request = async <Request extends GitHubIssuesRequest>(
    command: Request
  ): Promise<Snapshot<Request['action']>> => success(await service.request(command))
  const importIssue = async (workItemId?: string): Promise<Snapshot> => {
    const preview = (
      await request({ action: 'previewLink', projectId, taskId: '42_1', workItemId })
    ).linkPreview!
    return request({ action: 'link', preview })
  }
  const restart = (): GitHubIssuesService => {
    const next = new GitHubIssuesService(persistence, github, () => {}, remotes)
    cleanup.push(() => next.close())
    return next
  }
  return {
    persistence,
    remote,
    request,
    importIssue,
    service,
    projectId,
    localId,
    clickupId,
    restart
  }
}

test('manual import coexists with ClickUp, prevents duplicates and never starts execution', async () => {
  const f = await fixture()
  const snapshot = await f.importIssue()
  assert.equal(snapshot.items.length, 1)
  assert.equal(snapshot.items[0].description, 'Reviewed initial scope')
  assert.equal(snapshot.items[0].task.vendor, 'github')
  assert.equal(snapshot.items[0].task.url, 'https://github.com/owner/repo/issues/1')
  const state = await f.persistence.load()
  assert.ok(state.ok)
  assert.equal(state.value.workItems.length, 3)
  assert.equal(
    state.value.workItems.find(({ id }) => id === f.clickupId)?.externalTask?.vendor,
    'clickup'
  )
  const item = state.value.workItems.find(({ id }) => id === snapshot.items[0].id)!
  assert.equal(item.timeline.length, 1)
  assert.deepEqual(item.implementationRuns, [])
  assert.equal(item.workspace, null)
  assert.equal(
    (await f.service.request({ action: 'previewLink', projectId: f.projectId, taskId: '42_1' })).ok,
    false
  )
  await f.request({ action: 'refresh', projectId: f.projectId })
  assert.equal((await f.request({ action: 'state' })).items.length, 1)
})

test('link preserves local scope and external closure becomes metadata without local completion', async () => {
  const f = await fixture()
  await f.importIssue(f.localId)
  f.remote.issues.get(1)!.body = 'Remote changed scope'
  f.remote.issues.get(1)!.state = 'closed'
  const snapshot = await f.request({ action: 'refresh', workItemId: f.localId })
  assert.equal(snapshot.items[0].task.status, 'closed')
  assert.equal(snapshot.items[0].task.pendingScope?.content, 'Remote changed scope')
  const state = await f.persistence.load()
  assert.ok(state.ok)
  const item = state.value.workItems.find(({ id }) => id === f.localId)!
  assert.equal(item.description, 'Accepted local scope')
  assert.equal(item.timeline.length, 1)
  await f.request({ action: 'unlink', workItemId: f.localId })
  const unlinked = await f.persistence.load()
  assert.ok(unlinked.ok)
  assert.equal(
    unlinked.value.workItems.find(({ id }) => id === f.localId)?.taskSourceHistory?.[0].vendor,
    'github'
  )
})

test('stage changes automatically replace progress labels, preserve unrelated labels and never close Issues', async () => {
  const f = await fixture()
  await f.importIssue(f.localId)
  f.remote.issues.get(1)!.labels.push({ name: 'review' })
  await f.request({ action: 'refresh', workItemId: f.localId })
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        githubIssuesSource: {
          ...project.githubIssuesSource!,
          lists: project.githubIssuesSource!.lists.map((list) => ({
            ...list,
            mappings: { planning: 'planning', review: 'review' }
          }))
        }
      })),
      workItems: state.workItems.map((item) =>
        item.id === f.localId
          ? {
              ...item,
              timeline: [
                ...item.timeline,
                createWorkItemTimelineEntry({ type: 'moved_to_planning', description: 'Plan' })
              ]
            }
          : item
      )
    }
  }))
  await waitFor(() => f.remote.issues.get(1)!.labels.some(({ name }) => name === 'planning'))
  assert.deepEqual(f.remote.issues.get(1)!.labels, [{ name: 'bug' }, { name: 'planning' }])
  assert.equal(f.remote.issues.get(1)!.state, 'open')
  assert.equal(f.remote.writes.length, 1)
  await f.request({ action: 'refresh', workItemId: f.localId })
  assert.equal(f.remote.writes.length, 1)
})

test('reviewed edits detect conflicts, retain pending commands and update only selected native fields', async () => {
  const f = await fixture()
  const snapshot = await f.importIssue(f.localId)
  const item = snapshot.items[0],
    task = item.task
  const edit = {
    action: 'edit' as const,
    workItemId: item.id,
    association: { taskId: task.id, accountId: task.accountId, listId: task.listId },
    baseline: {
      name: item.name,
      description: item.description,
      status: task.status,
      labels: task.labels,
      assigneeIds: task.assignees.map(({ id }) => id)
    },
    name: 'Reviewed edit',
    description: item.description,
    labels: ['bug', 'review']
  }
  f.remote.issues.get(1)!.title = 'Someone else edited it'
  refused(await f.service.request(edit), /This task changed in GitHub Issues/)
  assert.equal(f.remote.writes.length, 0)
  assert.equal((await f.request({ action: 'state' })).items[0].task.pendingEdit?.state, 'conflict')
  await f.request({ action: 'discardEdit', workItemId: item.id })
  const fresh = (await f.request({ action: 'state' })).items[0]
  await f.request({ ...edit, baseline: { ...edit.baseline, name: fresh.name }, assigneeIds: [8] })
  assert.deepEqual(f.remote.writes[0].body, {
    title: 'Reviewed edit',
    labels: ['bug', 'review'],
    assignees: ['other']
  })
})

test('publication survives uncertain outcomes and reconciles instead of creating a duplicate', async () => {
  const f = await fixture()
  const previews = (
    await f.request({
      action: 'previewPublish',
      projectId: f.projectId,
      listId: '42',
      workItemIds: [f.localId]
    })
  ).publicationPreviews!
  f.remote.timeout = true
  const published = await f.request({ action: 'publish', previews })
  assert.equal(published.publications?.[0].outcome.state, 'uncertain')
  assert.equal(published.items.length, 0)
  assert.equal(f.remote.writes.length, 1)
  await f.service.close()
  const restarted = f.restart()
  success(await restarted.request({ action: 'publish', previews }))
  const reconciled = success(await restarted.request({ action: 'state' }))
  assert.equal(reconciled.publications?.[0].outcome.state, 'published')
  assert.equal(reconciled.items[0].task.id, '42_2')
  assert.equal(f.remote.writes.length, 1)
})

test('import works with read-only access and failed writes retain durable approved commands', async () => {
  const f = await fixture()
  f.remote.failWrites = true
  const item = (await f.importIssue(f.localId)).items[0]
  const reply = await f.service.request({
    action: 'edit',
    workItemId: item.id,
    association: { taskId: item.task.id, accountId: item.task.accountId, listId: item.task.listId },
    baseline: { name: item.name, description: item.description, status: item.task.status },
    name: 'Change',
    description: item.description
  })
  refused(reply, /GitHub Issues operation failed/)
  const retained = (await f.request({ action: 'state' })).items[0]
  assert.equal(retained.task.pendingEdit?.state, 'failed')
  f.remote.failWrites = false
  await f.request({ action: 'retryEdit', workItemId: item.id })
  assert.equal(f.remote.issues.get(1)!.title, 'Change')
})

test('execution rejects reassignment, transferred Issues and changed CLI accounts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const f = await fixture()
  await f.importIssue(f.localId)
  f.remote.issues.get(1)!.assignees = [{ id: 8, login: 'other' }]
  await assert.rejects(() => f.service.prepareTaskForExecution(f.localId), /warning/)
  await f.request({ action: 'resolve', workItemId: f.localId, resolution: 'keep' })
  await f.service.prepareTaskForExecution(f.localId)
  t.mock.timers.tick(30_000)
  f.remote.moved = true
  await assert.rejects(() => f.service.prepareTaskForExecution(f.localId), /moved/)
  f.remote.moved = false
  await f.request({ action: 'refresh', workItemId: f.localId })
  f.remote.account = 8
  await assert.rejects(
    () => f.service.prepareTaskForExecution(f.localId),
    /original tracker account/
  )
})

test('browser paginates, scopes queries and exposes only Issues from the selected repository', async () => {
  const f = await fixture()
  const issue = f.remote.issues.get(1)!
  f.remote.search = Array.from({ length: 31 }, (_, index) => ({
    ...issue,
    number: index + 1,
    html_url: `https://github.com/owner/repo/issues/${index + 1}`
  }))
  const first = await f.request({
    action: 'browse',
    projectId: f.projectId,
    repositoryId: '42',
    query: 'button',
    mine: true
  })
  assert.equal(first.browser?.issues.length, 30)
  assert.equal(first.browser?.hasNext, true)
  const path = f.remote.requests.find((path) => path.startsWith('/search/issues'))!
  assert.equal(
    new URL(path, 'https://api.github.com').searchParams.get('q'),
    'repo:owner/repo is:issue is:open assignee:me button'
  )
  const next = await f.request({
    action: 'browse',
    projectId: f.projectId,
    repositoryId: '42',
    page: 2
  })
  assert.equal(next.browser?.issues.length, 1)
  assert.equal(next.browser?.hasNext, false)
  assert.equal(
    (await f.service.request({ action: 'browse', projectId: f.projectId, repositoryId: '43' })).ok,
    false
  )
  assert.equal(
    (await f.request({ action: 'remotes', projectId: f.projectId })).remotes?.[0].remote,
    'upstream'
  )
})

test('browser marks linked Issues, including archived ones and other Projects, until they are unlinked', async () => {
  const f = await fixture()
  f.remote.search.push({
    ...f.remote.issues.get(1)!,
    number: 2,
    html_url: 'https://github.com/owner/repo/issues/2'
  })
  const imported = async (): Promise<boolean[] | undefined> =>
    (
      await f.request({ action: 'browse', projectId: f.projectId, repositoryId: '42' })
    ).browser?.issues.map((issue) => issue.imported)
  // The fixture's ClickUp task has the same ID as Issue #1.
  assert.deepEqual(await imported(), [false, false])
  await f.importIssue(f.localId)
  assert.deepEqual(await imported(), [true, false])
  const otherProjectId = randomUUID()
  const saved = await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: [
        ...state.projects,
        {
          ...state.projects[0],
          id: otherProjectId,
          name: 'Other',
          repositoryLocation: `${state.projects[0].repositoryLocation}-other`
        }
      ],
      workItems: state.workItems.map((item) =>
        item.id === f.localId
          ? {
              ...item,
              projectId: otherProjectId,
              archivedAt: new Date().toISOString()
            }
          : item
      )
    }
  }))
  assert.ok(saved.ok)
  assert.deepEqual(await imported(), [true, false])
  await f.request({ action: 'unlink', workItemId: f.localId })
  assert.deepEqual(await imported(), [false, false])
  await f.importIssue()
  assert.deepEqual(await imported(), [true, false])
})

test('Issue references validate repository scope and closing text is editable without duplicate references', () => {
  assert.equal(parseIssueReference('#12', '42', 'owner/repo'), '42_12')
  assert.equal(parseIssueReference('#0012', '42', 'owner/repo'), '42_12')
  assert.equal(parseIssueReference('999999999999999999999999', '42', 'owner/repo'), null)
  assert.equal(
    parseIssueReference('https://github.com/owner/repo/issues/12', '42', 'owner/repo'),
    '42_12'
  )
  assert.equal(
    parseIssueReference('https://github.com/other/repo/issues/12', '42', 'owner/repo'),
    null
  )
  assert.equal(
    parseIssueReference('https://github.com/owner/repo/pull/12', '42', 'owner/repo'),
    null
  )
  assert.equal(parseIssueReference('0', '42', 'owner/repo'), null)
  assert.equal(
    githubIssuesRequestSchema.safeParse({
      action: 'browse',
      projectId: randomUUID(),
      repositoryId: '../../user'
    }).success,
    false
  )
  const task = externalTaskSchema.parse(
    externalTask(
      {
        id: '42_12',
        name: 'Issue',
        listId: '42',
        url: 'https://github.com/owner/repo/issues/12',
        description: '',
        status: 'open',
        assignees: [],
        priority: null,
        dueDate: null
      },
      7,
      'github'
    )
  )
  assert.equal(externalTaskSchema.safeParse({ ...task, url: 'not-a-url' }).success, false)
  assert.equal(
    taskPRReference(task, 'Reviewed PR'),
    'Reviewed PR\n\nCloses https://github.com/owner/repo/issues/12'
  )
  assert.equal(
    taskPRReference(task, 'Closes https://github.com/owner/repo/issues/12'),
    'Closes https://github.com/owner/repo/issues/12'
  )
})

test('label conflicts preserve unrelated remote changes, while Issue state remains independently editable', async () => {
  const f = await fixture()
  const item = (await f.importIssue(f.localId)).items[0]
  f.remote.issues.get(1)!.labels.push({ name: 'added-by-teammate' })
  const command = {
    action: 'edit' as const,
    workItemId: item.id,
    association: { taskId: item.task.id, accountId: item.task.accountId, listId: item.task.listId },
    baseline: {
      name: item.name,
      description: item.description,
      status: item.task.status,
      labels: item.task.labels
    },
    name: item.name,
    description: item.description,
    labels: ['bug', 'planning']
  }
  refused(await f.service.request(command), /This task changed in GitHub Issues/)
  assert.equal(f.remote.writes.length, 0)
  assert.deepEqual(
    f.remote.issues.get(1)!.labels.map(({ name }) => name),
    ['bug', 'added-by-teammate']
  )
  await f.request({ action: 'discardEdit', workItemId: item.id })
  await f.request({ ...command, labels: undefined, status: 'closed' })
  assert.deepEqual(f.remote.writes[0].body, { state: 'closed' })
})

test('an uncertain publication in another tracker prevents linking or publishing an Issue', async () => {
  const f = await fixture()
  const previews = (
    await f.request({
      action: 'previewPublish',
      projectId: f.projectId,
      listId: '42',
      workItemIds: [f.localId]
    })
  ).publicationPreviews!
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === f.localId
          ? {
              ...item,
              clickUpPublication: {
                operationId: randomUUID(),
                preview: { ...previews[0], listId: '100' },
                state: 'uncertain',
                taskId: null,
                error: null
              }
            }
          : item
      )
    }
  }))
  refused(
    await f.service.request({ action: 'publish', previews }),
    /Reconcile the existing publication before changing trackers/
  )
  assert.equal(
    (
      await f.service.request({
        action: 'previewLink',
        projectId: f.projectId,
        workItemId: f.localId,
        taskId: '42_1'
      })
    ).ok,
    false
  )
  assert.equal(f.remote.writes.length, 0)
})

test('link confirmation detects changed Issue labels after the reviewed preview', async () => {
  const f = await fixture()
  const preview = (
    await f.request({ action: 'previewLink', projectId: f.projectId, taskId: '42_1' })
  ).linkPreview!
  assert.deepEqual(preview.labels, ['bug'])
  f.remote.issues.get(1)!.labels.push({ name: 'review' })
  refused(await f.service.request({ action: 'link', preview }), /Remote task changed/)
  assert.equal((await f.request({ action: 'state' })).items.length, 0)
})

test('unmapped stage changes and unrelated local edits do not refresh Issues', async () => {
  const f = await fixture()
  await f.importIssue(f.localId)
  const before = f.remote.requests.length
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === f.localId
          ? {
              ...item,
              description: 'Updated accepted local scope',
              timeline: [
                ...item.timeline,
                createWorkItemTimelineEntry({ type: 'moved_to_planning', description: 'Plan' })
              ]
            }
          : item
      )
    }
  }))
  // This queued command waits for any automatically scheduled refresh before returning.
  await f.request({ action: 'taskOptions', workItemId: f.localId })
  assert.deepEqual(f.remote.requests.slice(before), ['/repositories/42/assignees?per_page=100'])
  assert.equal(f.remote.writes.length, 0)
})

test('automatic stage sync works after restart and retains failed label writes for explicit retry', async () => {
  const f = await fixture()
  await f.importIssue(f.localId)
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        githubIssuesSource: {
          ...project.githubIssuesSource!,
          lists: project.githubIssuesSource!.lists.map((list) => ({
            ...list,
            mappings: { planning: 'planning' }
          }))
        }
      }))
    }
  }))
  await f.service.close()
  const restarted = f.restart()
  f.remote.failWrites = true
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === f.localId
          ? {
              ...item,
              timeline: [
                ...item.timeline,
                createWorkItemTimelineEntry({ type: 'moved_to_planning', description: 'Plan' })
              ]
            }
          : item
      )
    }
  }))
  // This queued command waits for the automatically scheduled refresh before reading state.
  await restarted.request({ action: 'taskOptions', workItemId: f.localId })
  const snapshot = success(await restarted.request({ action: 'state' }))
  assert.equal(snapshot.items[0].task.pendingEdit?.state, 'failed')
  assert.equal(f.remote.writes.length, 1)
  assert.deepEqual(f.remote.issues.get(1)!.labels, [{ name: 'bug' }])
  f.remote.failWrites = false
  success(await restarted.request({ action: 'retryEdit', workItemId: f.localId }))
  assert.deepEqual(f.remote.issues.get(1)!.labels, [{ name: 'bug' }, { name: 'planning' }])
})

/** Links Issues 1 to `count` to as many Work Items. */
async function linkIssues(f: IssueFixture, count: number): Promise<void> {
  await f.importIssue(f.localId)
  const issue = f.remote.issues.get(1)!
  for (let number = 2; number <= count; number++)
    f.remote.issues.set(number, {
      ...issue,
      number,
      html_url: `https://github.com/owner/repo/issues/${number}`
    })
  await f.persistence.update((state) => {
    const linked = state.workItems.find(({ id }) => id === f.localId)!
    const copies = Array.from({ length: count - 1 }, (_, index) => ({
      ...linked,
      id: randomUUID(),
      externalTask: {
        ...linked.externalTask!,
        id: `42_${index + 2}`,
        url: `https://github.com/owner/repo/issues/${index + 2}`
      }
    }))
    return { ok: true, value: { ...state, workItems: [...state.workItems, ...copies] } }
  })
}

test('a refresh reads linked Issues side by side and their repository once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const f = await fixture()
  await linkIssues(f, 20)
  t.mock.timers.tick(60_000)
  f.remote.requests.length = 0
  await f.request({ action: 'refresh' })
  const isIssue = (path: string): boolean => /\/issues\/\d+$/.test(path)
  assert.equal(f.remote.requests.filter(isIssue).length, 20)
  assert.equal(f.remote.requests.filter((path) => path === '/repositories/42').length, 1)
  assert.equal(
    f.remote.requests.findIndex(isIssue) + 6,
    f.remote.requests.indexOf('/repositories/42')
  )
})

test('an exhausted request budget leaves the Issues that were not read as they were', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const f = await fixture()
  await linkIssues(f, 60)
  t.mock.timers.tick(60_000)
  refused(await f.service.request({ action: 'refresh' }), /budget is resting/)
  const { items } = await f.request({ action: 'state' })
  assert.equal(items.filter(({ task }) => task.availability === 'unavailable').length, 1)
})

test('label updates record timeline entries and retryUpdate skips labels that already arrived', async () => {
  const f = await fixture()
  await f.importIssue(f.localId)
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        githubIssuesSource: {
          ...project.githubIssuesSource!,
          lists: project.githubIssuesSource!.lists.map((list) => ({
            ...list,
            mappings: { planning: 'planning', review: 'review' }
          }))
        }
      }))
    }
  }))
  f.remote.failWrites = true
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === f.localId
          ? {
              ...item,
              timeline: [
                ...item.timeline,
                createWorkItemTimelineEntry({ type: 'moved_to_review', description: 'Review' })
              ]
            }
          : item
      )
    }
  }))
  await f.request({ action: 'taskOptions', workItemId: f.localId })
  const failedState = await f.persistence.load()
  assert.ok(failedState.ok)
  const failedEntries = failedState.value.workItems
    .find(({ id }) => id === f.localId)!
    .timeline.filter(
      (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
    )
  assert.equal(failedEntries.length, 1)
  assert.equal(failedEntries[0].payload.service, 'github')
  assert.equal(failedEntries[0].payload.field, 'labels')
  assert.equal(failedEntries[0].payload.previousValue, null)
  assert.equal(failedEntries[0].payload.nextValue, 'review')
  assert.equal(failedEntries[0].payload.result, 'failed')

  // The label already arrived remotely before Try again runs.
  f.remote.failWrites = false
  f.remote.issues.get(1)!.labels.push({ name: 'review' })
  const writesBefore = f.remote.writes.length
  await f.request({
    action: 'retryUpdate',
    workItemId: f.localId,
    entryId: failedEntries[0].id
  })
  assert.equal(f.remote.writes.length, writesBefore)
  const retriedState = await f.persistence.load()
  assert.ok(retriedState.ok)
  const retriedEntries = retriedState.value.workItems
    .find(({ id }) => id === f.localId)!
    .timeline.filter(
      (entry): entry is TaskProgressUpdateEntry => entry.type === 'task_progress_updated'
    )
  assert.equal(retriedEntries.length, 1)
  assert.equal(retriedEntries[0].id, failedEntries[0].id)
  assert.equal(retriedEntries[0].payload.result, 'skipped')
})

for (const [diagnostic, reason, sent] of [
  ['dial tcp: connection refused', 'offline', 'no'],
  ['no such host', 'offline', 'no'],
  ['timeout', 'offline', 'unknown'],
  ['connection reset', 'offline', 'unknown'],
  ['HTTP 401', 'signedOut', 'refused'],
  ['HTTP 403', 'denied', 'refused'],
  ['HTTP 404', 'missing', 'refused'],
  ['HTTP 422', 'refused', 'refused'],
  ['HTTP 429', 'limit', 'refused'],
  ['rate limit exceeded (HTTP 403)', 'limit', 'refused'],
  ['HTTP 500', 'service', 'unknown'],
  ['invalid JSON', 'unreadable', 'unknown'],
  ['unknown', 'other', 'unknown']
] as const) {
  test(`GitHub Issues classifies ${diagnostic}`, async () => {
    const client = new GitHubIssuesClient(
      new GitHubClient(async () => {
        if (diagnostic === 'invalid JSON') return 'secret'
        throw new GitHubError('secret', 'failed', {
          failure: githubCommandFailure(diagnostic, false)
        })
      })
    )
    const before = Date.now()
    await assert.rejects(client.task('1_2'), (error) => {
      assert.ok(error instanceof TaskSourceError)
      assert.equal(error.reason, reason)
      assert.equal(error.sent, sent)
      if (reason === 'limit') assert.ok(error.retryAt && error.retryAt >= before + 60000)
      else assert.equal(error.retryAt, null)
      assert.doesNotMatch(error.message, /secret/)
      return true
    })
    if (reason === 'limit')
      await assert.rejects(client.task('1_2'), {
        reason: 'limit',
        sent: 'no',
        retryAt: client.retryAt
      })
  })
}
test('a transferred Issue can also change number', async () => {
  const client = new GitHubIssuesClient(
    new GitHubClient(async () =>
      JSON.stringify({
        number: 3,
        title: 'Issue',
        body: null,
        html_url: 'https://github.com/a/b/issues/3',
        state: 'open',
        assignees: [],
        labels: []
      })
    )
  )
  await assert.rejects(client.task('1_2'), { reason: 'moved' })
})
