import type { ElectronApplication } from '@playwright/test'

export async function installGitHubIssuesJourney(
  application: ElectronApplication,
  root: string
): Promise<void> {
  await application.evaluate(async ({ app, ipcMain, BrowserWindow }, root) => {
    const { createRequire } = process.getBuiltinModule('node:module')
    const { readFileSync } = process.getBuiltinModule('node:fs')
    const { join } = process.getBuiltinModule('node:path')
    const req = createRequire(join(root, 'package.json'))
    const ts = req('typescript') as typeof import('typescript')
    const previous = req.extensions['.ts']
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
      const { GitHubIssuesService } = req(
        join(root, 'src/main/integrations/github/GitHubIssuesService.ts')
      ) as typeof import('../src/main/integrations/github/GitHubIssuesService')
      const { GitHubClient } = req(
        join(root, 'src/main/integrations/github/GitHubClient.ts')
      ) as typeof import('../src/main/integrations/github/GitHubClient')
      const { GitHubWorkspace } = req(
        join(root, 'src/main/integrations/github/GitHubWorkspace.ts')
      ) as typeof import('../src/main/integrations/github/GitHubWorkspace')
      const { PersistenceService } = req(
        join(root, 'src/main/persistence/PersistenceService.ts')
      ) as typeof import('../src/main/persistence/PersistenceService')
      const persistence = new PersistenceService(app.getPath('userData'))
      const issue = {
        number: 12,
        title: 'Incoming GitHub work',
        body: 'Reviewed Issue scope',
        state: 'open',
        html_url: 'https://github.com/team/upstream/issues/12',
        labels: [{ name: 'bug' }],
        assignees: [{ id: 7, login: 'alex' }]
      }
      const repository = {
        id: 42,
        name: 'upstream',
        owner: { login: 'team' },
        default_branch: 'main',
        permissions: { push: false }
      }
      const client = new GitHubClient(async (args, input) => {
        const methodIndex = args.indexOf('--method'),
          method = args[methodIndex + 1],
          path = args[methodIndex + 2]
        const parsed = new URL(path, 'https://api.github.com')
        let result: unknown
        if (parsed.pathname === '/user')
          result = { id: 7, login: 'alex', avatar_url: 'https://github.com/alex.png' }
        else if (['/repos/team/upstream', '/repositories/42'].includes(parsed.pathname))
          result = repository
        else if (parsed.pathname === '/repositories/42/labels')
          result = [{ name: 'bug' }, { name: 'planning' }]
        else if (parsed.pathname === '/repositories/42/assignees')
          result = [{ id: 7, login: 'alex' }]
        else if (parsed.pathname === '/search/issues')
          result = { total_count: 1, incomplete_results: false, items: [issue] }
        else if (parsed.pathname === '/repositories/42/issues/12') {
          if (method === 'PATCH') {
            const body = JSON.parse(input!) as {
              title?: string
              body?: string
              state?: string
              labels?: string[]
            }
            if (body.title !== undefined) issue.title = body.title
            if (body.body !== undefined) issue.body = body.body
            if (body.state !== undefined) issue.state = body.state
            if (body.labels !== undefined) issue.labels = body.labels.map((name) => ({ name }))
          }
          result = issue
        } else throw new Error(`Unexpected fixture request ${path}`)
        return JSON.stringify(args.includes('--slurp') ? [result] : result)
      })
      const workspace = new GitHubWorkspace()
      workspace.remotes = async () => [{ name: 'upstream', owner: 'team', repository: 'upstream' }]
      const service = new GitHubIssuesService(
        persistence,
        client,
        () => {
          void persistence.load().then((state) => {
            if (!state.ok) return
            for (const window of BrowserWindow.getAllWindows()) {
              window.webContents.send('workspace:projects-changed', {
                ok: true,
                projects: state.value.projects,
                workItems: state.value.workItems
              })
              window.webContents.send('integrations:github-issues-changed')
            }
          })
        },
        workspace
      )
      ipcMain.removeHandler('integrations:github-issues')
      ipcMain.handle('integrations:github-issues', (_event, command: unknown) =>
        service.request(command)
      )
      app.on('will-quit', () => {
        void service.close()
      })
      for (const window of BrowserWindow.getAllWindows())
        window.webContents.send('integrations:github-issues-changed')
    } finally {
      if (previous) req.extensions['.ts'] = previous
      else delete req.extensions['.ts']
    }
  }, root)
}
