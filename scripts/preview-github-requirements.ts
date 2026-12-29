import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { _electron as electron, type ElectronApplication } from '@playwright/test'
import { resolveConfig } from 'electron-vite'
import { createServer, type ViteDevServer } from 'vite'
import type { AppApi } from '../src/shared/appApi.ts'
import type {
  GitHubPullRequest,
  GitHubPullRequestRequirements,
  GitHubRequest
} from '../src/shared/integrations/github/contracts.ts'

interface PreviewScenario {
  name: string
  mergeState: string
  requirements: GitHubPullRequestRequirements
}

const checksUrl = 'https://github.com/octocat/repo/pull/42/checks'
const scenarios: PreviewScenario[] = [
  {
    name: 'Required and optional checks',
    mergeState: 'blocked',
    requirements: {
      status: 'available',
      required: [
        { name: 'ci/types', result: 'passed', url: checksUrl },
        { name: 'ci/build', result: 'running', url: checksUrl }
      ],
      optional: [
        { name: 'ci/format', result: 'passed', url: checksUrl },
        { name: 'ci/lint', result: 'failed', url: checksUrl }
      ],
      approvals: { missing: 1, changesRequested: false },
      conflicts: false,
      checksUrl
    }
  },
  {
    name: 'Requirements unavailable',
    mergeState: 'blocked',
    requirements: { status: 'unavailable' }
  },
  {
    name: 'Optional checks only',
    mergeState: 'unstable',
    requirements: {
      status: 'available',
      required: [],
      optional: [
        { name: 'ci/lint', result: 'failed', url: checksUrl },
        { name: 'ci/perf', result: 'running', url: checksUrl }
      ],
      approvals: { missing: 0, changesRequested: false },
      conflicts: false,
      checksUrl
    }
  },
  {
    name: 'All requirements satisfied',
    mergeState: 'clean',
    requirements: {
      status: 'available',
      required: [{ name: 'ci/build', result: 'passed', url: checksUrl }],
      optional: [{ name: 'ci/lint', result: 'passed', url: checksUrl }],
      approvals: { missing: 0, changesRequested: false },
      conflicts: false,
      checksUrl: null
    }
  }
]

/** Supplies demo GitHub responses entirely inside the isolated Electron process. */
async function showScenario(app: ElectronApplication, scenario: PreviewScenario): Promise<void> {
  await app.evaluate(({ ipcMain, BrowserWindow }, selected) => {
    const pr: GitHubPullRequest = {
      number: 42,
      title: 'Requirements display',
      body: 'Preview the pull request requirements and checks above this description.',
      url: 'https://github.com/octocat/repo/pull/42',
      state: 'open',
      draft: false,
      headBranch: 'cubit/requirements',
      baseBranch: 'dev',
      headCommit: 'a'.repeat(40),
      mergeState: selected.mergeState,
      autoMerge: false,
      syncedAt: new Date().toISOString()
    }
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      if (request.action === 'syncWorkItem')
        return {
          ok: true,
          connected: true,
          branch: pr.headBranch,
          pullRequest: pr,
          merge: {
            methods: ['squash'],
            autoMergeAllowed: true,
            defaultMethod: 'squash',
            reviewedCommit: pr.headCommit
          },
          requirements: selected.requirements
        }
      if (request.action === 'branchStatus')
        return {
          ok: true,
          publication: {
            state: 'published',
            branch: pr.headBranch,
            localCommit: pr.headCommit,
            remoteCommit: pr.headCommit
          }
        }
      return { ok: false, error: 'This demo does not perform GitHub operations.' }
    })
    for (const window of BrowserWindow.getAllWindows())
      window.webContents.send('integrations:github-changed')
  }, scenario)
  console.log(`Preview: ${scenario.name}`)
}

async function main(): Promise<void> {
  const userData = await mkdtemp(join(tmpdir(), 'cubit-github-preview-'))
  let server: ViteDevServer | undefined
  let app: ElectronApplication | undefined
  let input: ReturnType<typeof createInterface> | undefined
  try {
    await writeFile(
      join(userData, 'settings.json'),
      JSON.stringify({
        'providers.codex': { enabled: false, executable: '', home: '', model: '', effort: '' },
        'providers.copilot': { enabled: false, executable: '', home: '', model: '', effort: '' },
        'models.recommendationKey': 'codex:unknown'
      })
    )
    const { config } = await resolveConfig({}, 'serve')
    if (!config?.renderer) throw new Error('Renderer configuration is missing.')
    server = await createServer(config.renderer)
    await server.listen()
    const rendererUrl = server.resolvedUrls?.local[0]
    if (!rendererUrl) throw new Error('Renderer development URL is missing.')
    const environment = { ...process.env }
    delete environment.ELECTRON_RUN_AS_NODE
    app = await electron.launch({
      args: [join(process.cwd(), 'out/main/index.js'), `--user-data-dir=${userData}`],
      env: {
        ...environment,
        ELECTRON_RENDERER_URL: rendererUrl,
        APPDATA: userData,
        LOCALAPPDATA: userData,
        XDG_CONFIG_HOME: userData,
        USERPROFILE: userData
      },
      timeout: 90_000
    })
    const closed = new Promise<void>((resolve) => app!.once('close', resolve))
    const page = await app.firstWindow()
    await page.waitForURL(rendererUrl, { timeout: 90_000 })
    await showScenario(app, scenarios[0])
    await page.evaluate(async (repositoryLocation) => {
      const api = (window as unknown as { api: AppApi }).api
      const project = await api.projects.request({
        action: 'create',
        name: 'GitHub UI demo',
        description: '',
        color: 'var(--color-proposal-1)',
        repositoryLocation
      })
      if (!project.ok) throw new Error(project.error)
      const item = await api.projects.request({
        action: 'createWorkItem',
        projectId: project.project.id,
        name: 'GitHub requirements preview',
        description: '',
        assistanceMode: false,
        lifecycleState: 'draft'
      })
      if (!item.ok) throw new Error(item.error)
    }, process.cwd())
    await page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'GitHub UI demo', exact: true })
      .click()
    await page.getByRole('main').getByText('GitHub requirements preview', { exact: true }).click()
    await page.getByRole('main').getByRole('button', { name: 'Open details', exact: true }).click()
    await page.getByRole('group', { name: 'Required checks', exact: true }).waitFor()
    console.log('Live demo ready. Edit renderer files to see changes immediately.')
    console.log(scenarios.map(({ name }, index) => `${index + 1}: ${name}`).join('\n'))
    console.log('Enter a number to change state. Close the demo window or enter q to quit.')
    input = createInterface({ input: process.stdin, output: process.stdout })
    let switching = Promise.resolve()
    input.on('line', (line) => {
      switching = switching
        .then(async () => {
          if (line.trim() === 'q') return app?.close()
          const scenario = scenarios[Number(line.trim()) - 1]
          if (scenario && app) await showScenario(app, scenario)
        })
        .catch(console.error)
    })
    const stop = (): void => {
      void app?.close().catch(console.error)
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    try {
      await closed
    } finally {
      process.removeListener('SIGINT', stop)
      process.removeListener('SIGTERM', stop)
    }
  } finally {
    input?.close()
    await app?.close().catch(() => undefined)
    await server?.close()
    await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
