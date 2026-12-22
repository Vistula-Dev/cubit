import type { ElectronApplication } from '@playwright/test'
import type { RemoteTask } from '../../src/main/integrations/taskSources/TaskSourceAdapter'

interface JourneyRemote {
  offline: boolean
  tasks: Map<string, RemoteTask>
  creates: number
}

export async function installClickUpJourney(app: ElectronApplication, root: string): Promise<void> {
  await app.evaluate(async ({ app, ipcMain, BrowserWindow }, root) => {
    const { createRequire } = process.getBuiltinModule('node:module')
    const { readFileSync } = process.getBuiltinModule('node:fs')
    const { join } = process.getBuiltinModule('node:path')
    const req = createRequire(join(root, 'package.json'))
    const ts = req('typescript') as typeof import('typescript')
    const previous = req.extensions['.ts']
    // Exercise the actual main service without adding test-only hooks to the application bundle.
    req.extensions['.ts'] = (module, filename): void => {
      const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.NodeNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true
        },
        fileName: filename
      })
      ;(module as unknown as { _compile: (code: string, filename: string) => void })._compile(
        compiled.outputText,
        filename
      )
    }
    try {
      const { ClickUpService } = req(
        join(root, 'src/main/integrations/clickup/ClickUpService.ts')
      ) as typeof import('../../src/main/integrations/clickup/ClickUpService')
      const { ClickUpClient } = req(
        join(root, 'src/main/integrations/clickup/ClickUpClient.ts')
      ) as typeof import('../../src/main/integrations/clickup/ClickUpClient')
      const { ClickUpCredentials } = req(
        join(root, 'src/main/integrations/clickup/ClickUpCredentials.ts')
      ) as typeof import('../../src/main/integrations/clickup/ClickUpCredentials')
      const { PersistenceService } = req(
        join(root, 'src/main/persistence/PersistenceService.ts')
      ) as typeof import('../../src/main/persistence/PersistenceService')
      const persistence = new PersistenceService(app.getPath('userData'))
      const credentials = new ClickUpCredentials(app.getPath('userData'), {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from(value.split('').reverse().join('')),
        decryptString: (value) => value.toString().split('').reverse().join('')
      })
      const remote: JourneyRemote = { offline: false, tasks: new Map(), creates: 0 }
      remote.tasks.set('incoming1', {
        id: 'incoming1',
        name: 'Incoming team work',
        markdown_description: 'Reviewed incoming scope',
        list: { id: '100' },
        team_id: 'workspace1',
        assignees: [{ id: 7, username: 'Alex' }],
        status: { status: 'open' }
      })
      Reflect.set(globalThis, '__clickUpJourney', remote)
      const client = new ClickUpClient(
        () => credentials.token(),
        async (url, options) => {
          if (remote.offline) throw new Error('offline')
          const path = new URL(String(url)).pathname.replace('/api/v2/', '')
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
              const task: RemoteTask = {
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
      )
      const service = new ClickUpService(persistence, credentials, client, () => {
        void service.state().then((state) => {
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('workspace:projects-changed', {
              ok: true,
              projects: state.projects,
              workItems: state.workItems
            })
            window.webContents.send('integrations:clickup-changed')
          }
        })
      })
      ipcMain.removeHandler('integrations:clickup')
      ipcMain.handle('integrations:clickup', (_event, request: unknown) => service.request(request))
      app.on('will-quit', () => {
        void service.close()
      })
      for (const window of BrowserWindow.getAllWindows())
        window.webContents.send('integrations:clickup-changed')
    } finally {
      if (previous) req.extensions['.ts'] = previous
      else delete req.extensions['.ts']
    }
  }, root)
}

export async function changeClickUpJourney(
  app: ElectronApplication,
  change: { offline?: boolean; name?: string; description?: string; status?: string }
): Promise<void> {
  await app.evaluate((_electron, change) => {
    const remote = Reflect.get(globalThis, '__clickUpJourney') as JourneyRemote
    if (change.offline !== undefined) remote.offline = change.offline
    const task = remote.tasks.get('created1')
    if (task) {
      if (change.name !== undefined) task.name = change.name
      if (change.description !== undefined) task.markdown_description = change.description
      if (change.status !== undefined) task.status.status = change.status
    }
  }, change)
}
