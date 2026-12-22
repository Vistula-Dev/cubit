import type { ElectronApplication } from '@playwright/test'
import type { ClickUpTask } from '../../src/main/integrations/clickup/clickUpTask'

interface FakeClickUp {
  offline: boolean
  tasks: Map<string, ClickUpTask>
  creates: number
}

/** Answers the ClickUp requests of the running app from memory. */
export async function installFakeClickUp(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ safeStorage }) => {
    // Linux runners have no keychain, so the token is only obscured.
    Object.assign(safeStorage, {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => 'test',
      encryptString: (value: string) => Buffer.from(value.split('').reverse().join('')),
      decryptString: (value: Buffer) => value.toString().split('').reverse().join('')
    })
    const remote: FakeClickUp = { offline: false, tasks: new Map(), creates: 0 }
    remote.tasks.set('incoming1', {
      id: 'incoming1',
      name: 'Incoming team work',
      markdown_description: 'Reviewed incoming scope',
      list: { id: '100' },
      team_id: 'workspace1',
      assignees: [{ id: 7, username: 'Alex' }],
      status: { status: 'open' }
    })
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
          statuses: [{ status: 'open' }, { status: 'done' }]
        }
      else if (path === 'team')
        body = {
          teams: [
            {
              id: 'workspace1',
              members: [{ user: { id: 7, username: 'Alex' } }, { user: { id: 8, username: 'Pat' } }]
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
          const task: ClickUpTask = {
            id: `created${++remote.creates}`,
            name: input.name,
            markdown_description: input.markdown_content,
            list: { id: '100' },
            team_id: 'workspace1',
            assignees: [{ id: 7, username: 'Alex' }],
            status: { status: 'open' }
          }
          remote.tasks.set(task.id, task)
          body = task
        } else body = { tasks: [...remote.tasks.values()], last_page: true }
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
  })
}

export async function changeFakeClickUp(
  app: ElectronApplication,
  change: { offline?: boolean; name?: string; description?: string; status?: string }
): Promise<void> {
  await app.evaluate((_electron, change) => {
    const remote = Reflect.get(globalThis, '__fakeClickUp') as FakeClickUp
    if (change.offline !== undefined) remote.offline = change.offline
    const task = remote.tasks.get('created1')
    if (task) {
      if (change.name !== undefined) task.name = change.name
      if (change.description !== undefined) task.markdown_description = change.description
      if (change.status !== undefined) task.status.status = change.status
    }
  }, change)
}
