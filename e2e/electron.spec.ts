import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'

let app: ElectronApplication | undefined
let page: Page
let userData: string

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), 'ai-agile-e2e-'))
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  app = await electron.launch({
    args: [
      join(process.cwd(), 'out/main/index.js'),
      '--disable-gpu',
      `--user-data-dir=${userData}`
    ],
    env: { ...environment, APPDATA: userData, LOCALAPPDATA: userData, XDG_CONFIG_HOME: userData }
  })
  page = await app.firstWindow()
})

test.afterEach(async () => {
  await app?.close()
  await rm(userData, { force: true, recursive: true })
})

async function openProjectCreation(): Promise<void> {
  await page.getByRole('button', { name: 'New Project' }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('E2E project')
}

async function createWorkItem(prompt: string): Promise<void> {
  await openProjectCreation()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(process.cwd())
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('button', { name: /E2E project/ }).click()
  await page.getByRole('button', { name: 'View Project Board' }).click()
  await page.getByRole('button', { name: 'New Work Item' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(prompt)
  await dialog.getByRole('button', { name: 'Create Work Item' }).click()
  await page.getByText(prompt, { exact: true }).click()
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

async function closeAndCheckProcesses(): Promise<void> {
  if (!app) return
  const descendants = processTree(app.process().pid!)
  await app.close()
  app = undefined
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

test('Project creation keeps an actionable repository failure open for correction', async () => {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByRole('button', { name: 'Browse local repository folders' })
  ).toBeVisible()
  const repository = dialog.getByRole('textbox', { name: 'Local repository folder' })
  await repository.fill(join(userData, 'missing'))
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(dialog.getByRole('alert')).toContainText('does not exist')

  await repository.fill(process.cwd())
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('button', { name: /E2E project/ })).toBeVisible()
})

test('built Electron app keeps the renderer sandboxed and opens the Work Item timeline', async () => {
  expect(
    await page.evaluate(() => ({
      conversations: typeof window.api.conversations.request,
      ipc: typeof (window as unknown as { electron?: { ipcRenderer?: unknown } }).electron
        ?.ipcRenderer,
      process: typeof (window as unknown as { process?: unknown }).process,
      require: typeof (window as unknown as { require?: unknown }).require,
      agentRuns: typeof window.api.agentRuns.request
    }))
  ).toEqual({
    conversations: 'function',
    ipc: 'undefined',
    process: 'undefined',
    require: 'undefined',
    agentRuns: 'function'
  })

  await createWorkItem('Open the timeline')
  await expect(page.getByRole('heading', { name: 'Timeline' })).toBeVisible()
  await expect(page.getByText('Work Item Created', { exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: 'Assistance mode' }).check()
  await expect(page.getByLabel('Provider', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Model', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Generate execution proposal' })).toBeDisabled()
  await page.getByRole('button', { name: 'Update Work Item' }).click()
  await page.getByText('Automation', { exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Assisted Work Items' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Execution proposal' })).toBeVisible()
  await expect(page.getByText('No execution proposal has been generated yet.')).toBeVisible()
  await closeAndCheckProcesses()
})

test('built app exposes the Project Conversation without renderer execution authority', async () => {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(process.cwd())
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('button', { name: /E2E project/ }).click()

  await expect(page.getByRole('heading', { name: 'E2E project Conversation' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeVisible()
  await expect(send).toHaveCSS('color', 'rgb(184, 184, 192)')
})
