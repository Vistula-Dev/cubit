import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  _electron as electron,
  expect,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { configureFakeCodex } from './fakeCodex'

/** The running app and its window. A test that restarts the app reads the new ones. */
export let app: ElectronApplication | undefined
export let page: Page
export let userData: string

function launchEnvironment(): Record<string, string> {
  const environment: Record<string, string | undefined> = {
    ...process.env,
    APPDATA: userData,
    LOCALAPPDATA: userData,
    XDG_CONFIG_HOME: userData,
    USERPROFILE: userData
  }
  delete environment.ELECTRON_RUN_AS_NODE
  delete environment.ELECTRON_RENDERER_URL
  return Object.fromEntries(
    Object.entries(environment).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
}

export async function launchApp(): Promise<void> {
  const executablePath = process.env.CUBIT_TEST_EXECUTABLE
  app = await electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : [join(process.cwd(), 'out/main/index.js')]),
      '--disable-gpu',
      // On Wayland without a GPU, Electron never reports the window as ready, so it stays hidden.
      ...(process.platform === 'linux' ? ['--ozone-platform=x11'] : []),
      `--user-data-dir=${userData}`
    ],
    env: launchEnvironment()
  })
  await app.firstWindow()
  // Restored floating windows can finish loading before the main window.
  await expect
    .poll(() => app!.windows().some((window) => window.url().endsWith('/index.html')), {
      intervals: [50, 100, 100, 200]
    })
    .toBe(true)
  page = app.windows().find((window) => window.url().endsWith('/index.html'))!
}

export async function closeApp(): Promise<void> {
  await app?.close()
  app = undefined
}

function processTree(rootPid: number): number[] {
  const rows =
    process.platform === 'win32'
      ? JSON.parse(
          execFileSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-Command',
              'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress'
            ],
            { encoding: 'utf8' }
          )
        )
      : execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' })
          .trim()
          .split('\n')
          .map((line) => {
            const [ProcessId, ParentProcessId] = line.trim().split(/\s+/).map(Number)
            return { ProcessId, ParentProcessId }
          })
  const processes = (Array.isArray(rows) ? rows : [rows]) as Array<{
    ProcessId: number
    ParentProcessId: number
  }>
  const descendants: number[] = []
  const parents = [rootPid]
  while (parents.length) {
    const parent = parents.shift()!
    for (const child of processes.filter(({ ParentProcessId }) => ParentProcessId === parent)) {
      descendants.push(child.ProcessId)
      parents.push(child.ProcessId)
    }
  }
  return descendants
}

export async function closeAndCheckProcesses(): Promise<void> {
  if (!app) return
  const descendants = processTree(app.process().pid!)
  await closeApp()
  for (let attempt = 0; attempt < 40; attempt++) {
    if (
      descendants.every((pid) => {
        try {
          process.kill(pid, 0)
          return false
        } catch {
          return true
        }
      })
    )
      return
    await delay(50)
  }
  throw new Error('An Electron descendant survived application shutdown.')
}

/** New Conversations take the default Model Target only once the provider has listed its models. */
async function waitForModels(): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { statuses } = await window.api.providers.request({ action: 'state' })
          return statuses.some(({ models }) => models.length > 0)
        }),
      { intervals: [50, 100, 100, 200] }
    )
    .toBe(true)
}

/** Every test gets its own data directory, fake Codex and running app. */
export const test = base.extend<{ cubit: void }>({
  cubit: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads fixture names from this pattern
    async ({}, runTest) => {
      userData = await mkdtemp(join(tmpdir(), 'cubit-e2e-'))
      try {
        await configureFakeCodex(userData)
        await launchApp()
        await waitForModels()
        await runTest()
      } finally {
        await closeApp().catch(() => undefined)
        app = undefined
        await rm(userData, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 })
      }
    },
    { auto: true }
  ]
})
