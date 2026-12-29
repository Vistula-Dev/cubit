import type { ElectronApplication, Page } from '@playwright/test'
import type { ClickUpTask } from '../../src/main/integrations/clickup/clickUpTask'
import type { TaskSourceList } from '../../src/shared/integrations/taskSources/externalTask'

interface FakeClickUpComment {
  id: string
  date: string
  comment_text: string
}

interface FakeClickUp {
  offline: boolean
  commentFail: boolean
  commentTimeout: boolean
  tasks: Map<string, ClickUpTask>
  comments: Map<string, FakeClickUpComment[]>
  updates: unknown[]
  creates: number
}

/** Answers the ClickUp requests of the running app from memory, starting with the task `incoming1`. */
export async function installFakeClickUp(
  app: ElectronApplication,
  incoming: Partial<ClickUpTask> = {},
  additionalTasks: Array<Partial<ClickUpTask> & Pick<ClickUpTask, 'id'>> = []
): Promise<void> {
  await app.evaluate(
    ({ safeStorage }, { incoming, additionalTasks }) => {
      // Linux runners have no keychain, so the token is only obscured.
      Object.assign(safeStorage, {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'test',
        encryptString: (value: string) => Buffer.from(value.split('').reverse().join('')),
        decryptString: (value: Buffer) => value.toString().split('').reverse().join('')
      })
      const createTask = (
        overrides: Partial<ClickUpTask> & Pick<ClickUpTask, 'id'>
      ): ClickUpTask => ({
        name: 'Incoming team work',
        markdown_description: 'Reviewed incoming scope',
        list: { id: '100' },
        team_id: 'workspace1',
        assignees: [{ id: 7, username: 'Alex' }],
        status: { status: 'open' },
        ...overrides
      })
      const remote: FakeClickUp = {
        offline: false,
        commentFail: false,
        commentTimeout: false,
        tasks: new Map(),
        comments: new Map(),
        updates: [],
        creates: 0
      }
      remote.tasks.set('incoming1', createTask({ id: 'incoming1', ...incoming }))
      for (const task of additionalTasks) remote.tasks.set(task.id, createTask(task))
      Reflect.set(globalThis, '__fakeClickUp', remote)
      const realFetch = globalThis.fetch
      globalThis.fetch = async (input, options) => {
        const url = new URL(input instanceof Request ? input.url : input)
        if (url.hostname !== 'api.clickup.com') return realFetch(input, options)
        if (remote.offline) throw new Error('offline')
        const path = url.pathname.replace('/api/v2/', '')
        let body: unknown
        if (path === 'user') body = { user: { id: 7, username: 'Alex' } }
        else if (path === 'list/100')
          body = {
            id: '100',
            name: 'Team delivery',
            permission_level: 'create',
            space: { id: 'space1' },
            statuses: [{ status: 'open' }, { status: 'building' }, { status: 'done' }]
          }
        else if (path === 'team')
          body = {
            teams: [
              {
                id: 'workspace1',
                members: [
                  { user: { id: 7, username: 'Alex' } },
                  { user: { id: 8, username: 'Pat' } }
                ]
              }
            ]
          }
        else if (path === 'space/space1')
          body = { features: { multiple_assignees: { enabled: true } } }
        else if (path === 'list/100/task') {
          if (options?.method === 'POST') {
            const input = JSON.parse(String(options.body)) as {
              name: string
              markdown_content: string
            }
            const task = createTask({
              id: `created${++remote.creates}`,
              name: input.name,
              markdown_description: input.markdown_content
            })
            remote.tasks.set(task.id, task)
            body = task
          } else body = { tasks: [...remote.tasks.values()], last_page: true }
        } else if (/^task\/[^/]+\/comment$/.test(path)) {
          const taskId = path.slice('task/'.length, -'/comment'.length)
          if (!remote.tasks.has(taskId)) return new Response('{}', { status: 404 })
          const list = remote.comments.get(taskId) ?? []
          if (options?.method === 'POST') {
            if (remote.commentFail) return new Response('{}', { status: 403 })
            const input = JSON.parse(String(options.body)) as { comment_text: string }
            list.push({
              id: String(list.length + 1),
              date: String(Date.now()),
              comment_text: input.comment_text
            })
            remote.comments.set(taskId, list)
            if (remote.commentTimeout) throw new Error('Timed out after server saved')
            body = { id: list.length }
          } else body = { comments: list }
        } else {
          const task = remote.tasks.get(path.replace('task/', ''))
          if (!task) return new Response('{}', { status: 404 })
          if (options?.method === 'PUT') {
            const input = JSON.parse(String(options.body)) as {
              name?: string
              markdown_content?: string
              status?: string
              priority?: number | null
              assignees?: { add: number[]; rem: number[] }
              due_date?: number | null
            }
            remote.updates.push(input)
            if (input.name !== undefined) task.name = input.name
            if (input.markdown_content !== undefined)
              task.markdown_description = input.markdown_content
            if (input.status !== undefined) task.status.status = input.status
            if (input.priority !== undefined)
              task.priority =
                input.priority === null
                  ? null
                  : { priority: ['urgent', 'high', 'normal', 'low'][input.priority - 1] }
            if (input.due_date !== undefined)
              task.due_date = input.due_date === null ? null : String(input.due_date)
            if (input.assignees)
              task.assignees = [
                ...task.assignees.filter(({ id }) => !input.assignees!.rem.includes(id)),
                ...input.assignees.add.map((id) => ({ id, username: id === 7 ? 'Alex' : 'Pat' }))
              ]
          }
          body = task
        }
        return new Response(JSON.stringify(body))
      }
    },
    { incoming, additionalTasks }
  )
}

/** What ClickUp holds for a task, whatever Cubit shows. */
export function readFakeClickUp(app: ElectronApplication, taskId: string): Promise<ClickUpTask> {
  return app.evaluate(
    (_electron, taskId) =>
      (Reflect.get(globalThis, '__fakeClickUp') as FakeClickUp).tasks.get(taskId)!,
    taskId
  )
}

export function readFakeClickUpComments(
  app: ElectronApplication,
  taskId: string
): Promise<FakeClickUpComment[]> {
  return app.evaluate(
    (_electron, taskId) =>
      (Reflect.get(globalThis, '__fakeClickUp') as FakeClickUp).comments.get(taskId) ?? [],
    taskId
  )
}

export function readFakeClickUpUpdates(app: ElectronApplication): Promise<unknown[]> {
  return app.evaluate(() => (Reflect.get(globalThis, '__fakeClickUp') as FakeClickUp).updates)
}

/** Connects the account and the List that holds the fake tasks, and imports one of them. */
export async function importFakeClickUpTask(
  page: Page,
  taskId: string,
  mappings: TaskSourceList['mappings'],
  commentFallback = false
): Promise<void> {
  await page.evaluate(
    async ({ taskId, mappings, commentFallback }) => {
      const { request } = window.api.integrations.clickup
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      const projectId = state.projects[0].id
      const connected = await request({ action: 'connect', token: 'pk_e2e_token' })
      if (!connected.ok) throw new Error(connected.error)
      const found = await request({ action: 'lists', ids: ['100'] })
      if (!found.ok) throw new Error(found.error)
      const bound = await request({
        action: 'bind',
        projectId,
        binding: {
          vendor: 'clickup',
          accountId: connected.account!.id,
          lists: found.lists.map((list) => ({ ...list, mappings })),
          commentFallback
        }
      })
      if (!bound.ok) throw new Error(bound.error)
      const reviewed = await request({ action: 'previewLink', projectId, taskId })
      if (!reviewed.ok) throw new Error(reviewed.error)
      const linked = await request({ action: 'link', preview: reviewed.linkPreview })
      if (!linked.ok) throw new Error(linked.error)
    },
    { taskId, mappings, commentFallback }
  )
}

export async function changeFakeClickUp(
  app: ElectronApplication,
  change: {
    offline?: boolean
    commentFail?: boolean
    commentTimeout?: boolean
    name?: string
    description?: string
    status?: string
  },
  taskId = 'created1'
): Promise<void> {
  await app.evaluate(
    (_electron, { change, taskId }) => {
      const remote = Reflect.get(globalThis, '__fakeClickUp') as FakeClickUp
      if (change.offline !== undefined) remote.offline = change.offline
      if (change.commentFail !== undefined) remote.commentFail = change.commentFail
      if (change.commentTimeout !== undefined) remote.commentTimeout = change.commentTimeout
      const task = remote.tasks.get(taskId)
      if (task) {
        if (change.name !== undefined) task.name = change.name
        if (change.description !== undefined) task.markdown_description = change.description
        if (change.status !== undefined) task.status.status = change.status
      }
    },
    { change, taskId }
  )
}
