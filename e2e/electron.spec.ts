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
  type Locator,
  type Page
} from '@playwright/test'
import type { ProviderId, ProviderStatus } from '../src/shared/providers'

let app: ElectronApplication | undefined
let page: Page
let userData: string

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), 'ai-agile-e2e-'))
  app = await electron.launch({
    args: [join(process.cwd(), 'out/main/index.js'), '--disable-gpu'],
    env: { ...process.env, APPDATA: userData, LOCALAPPDATA: userData, XDG_CONFIG_HOME: userData }
  })
  page = await app.firstWindow()
})

test.afterEach(async () => {
  await app?.close()
  await rm(userData, { force: true, recursive: true })
})

async function createWorkItem(prompt: string): Promise<void> {
  await page.getByRole('button', { name: 'New Project' }).click()
  let dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'New Project' })).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('E2E project')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('button', { name: /E2E project/ }).click()
  await page.getByRole('button', { name: 'New Work Item' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'New Work Item' })).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(prompt)
  await dialog.getByRole('button', { name: 'Create Work Item' }).click()
  await page.getByText(prompt, { exact: true }).click()
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Edit Work Item' })
  ).toBeVisible()
}

async function refreshProvider(
  id: Extract<ProviderId, 'ollama' | 'lmstudio'>
): Promise<ProviderStatus> {
  const name = id === 'ollama' ? 'Ollama' : 'LM Studio'
  await page.getByRole('button', { name: 'Provider Settings' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Provider Settings' })).toBeVisible()
  const card = dialog.getByRole('heading', { name, exact: true }).locator('xpath=../..')
  const refresh = card.getByRole('button', { name: 'Refresh status and models' })
  const previousCheck = await page.evaluate(
    async (provider) =>
      (await window.api.providers.request({ action: 'status' })).statuses.find(
        ({ id: statusId }) => statusId === provider
      )?.checkedAt,
    id
  )
  await refresh.click()
  await expect
    .poll(
      async () =>
        page.evaluate(
          async ({ provider, checkedAt }) => {
            const status = (await window.api.providers.request({ action: 'status' })).statuses.find(
              ({ id: statusId }) => statusId === provider
            )
            return Boolean(status && !status.busy && status.checkedAt !== checkedAt)
          },
          { provider: id, checkedAt: previousCheck }
        ),
      { timeout: 30_000 }
    )
    .toBe(true)
  const status = await page.evaluate(
    async (provider) =>
      (await window.api.providers.request({ action: 'status' })).statuses.find(
        ({ id: statusId }) => statusId === provider
      ),
    id
  )
  await page.keyboard.press('Escape')
  expect(status).toBeDefined()
  return status as ProviderStatus
}

async function selectOption(dialog: Locator, label: string, option: string): Promise<void> {
  await dialog.getByLabel(label, { exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function prepareRun(
  provider: 'ollama' | 'lmstudio',
  modelName: string,
  prompt: string
): Promise<Locator> {
  await createWorkItem(prompt)
  const dialog = page.getByRole('dialog')
  await selectOption(dialog, 'Provider', provider === 'ollama' ? 'Ollama' : 'LM Studio')
  await selectOption(dialog, 'Model', modelName)
  await dialog.getByRole('textbox', { name: 'Project directory' }).fill(process.cwd())
  await selectOption(dialog, 'Sandbox', 'Read only')
  return dialog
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

test('built Electron app keeps the renderer sandboxed and opens the Work Item timeline', async () => {
  expect(
    await page.evaluate(() => ({
      ipc: typeof (window as unknown as { electron?: { ipcRenderer?: unknown } }).electron
        ?.ipcRenderer,
      process: typeof (window as unknown as { process?: unknown }).process,
      require: typeof (window as unknown as { require?: unknown }).require,
      agentRuns: typeof window.api.agentRuns.request,
      runs: typeof window.api.runs.request
    }))
  ).toEqual({
    ipc: 'undefined',
    process: 'undefined',
    require: 'undefined',
    agentRuns: 'function',
    runs: 'function'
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

for (const provider of [
  { id: 'ollama' as const, model: process.env.OLLAMA_TEST_MODEL ?? 'qwen3:8b' },
  { id: 'lmstudio' as const, model: process.env.LMSTUDIO_TEST_MODEL ?? 'qwen/qwen3-vl-8b' }
]) {
  test(`@local-model completes a Run with ${provider.id}`, async () => {
    test.setTimeout(240_000)
    const status = await refreshProvider(provider.id)
    const model = status.models.find(({ id }) => id === provider.model)
    test.skip(
      !status.available || !model,
      `${provider.id} with ${provider.model} is not available on this developer machine.`
    )
    const dialog = await prepareRun(
      provider.id,
      model!.name,
      'Reply with E2E_OK only, without using tools'
    )
    await dialog.getByRole('button', { name: 'Run task' }).click()
    await expect(dialog.getByText('completed', { exact: true })).toBeVisible({ timeout: 180_000 })
    await expect(dialog.locator('pre')).toContainText('E2E_OK')
    await closeAndCheckProcesses()
  })
}

test('@local-model cancels a Run and cleans up every app-owned process', async () => {
  test.setTimeout(90_000)
  let selection: { id: 'ollama' | 'lmstudio'; model: ProviderStatus['models'][number] } | undefined
  for (const candidate of [
    { id: 'ollama' as const, model: process.env.OLLAMA_TEST_MODEL ?? 'qwen3:8b' },
    { id: 'lmstudio' as const, model: process.env.LMSTUDIO_TEST_MODEL ?? 'qwen/qwen3-vl-8b' }
  ]) {
    const status = await refreshProvider(candidate.id)
    const model = status.models.find(({ id }) => id === candidate.model)
    if (status.available && model) {
      selection = { id: candidate.id, model }
      break
    }
  }
  test.skip(!selection, 'No supported local provider/model is available on this developer machine.')
  const dialog = await prepareRun(
    selection!.id,
    selection!.model.name,
    'Count upward indefinitely until cancelled'
  )
  await dialog.getByRole('button', { name: 'Run task' }).click()
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  await expect(dialog.getByText('starting', { exact: true })).toBeVisible()
  await expect(cancel).toBeEnabled({ timeout: 30_000 })
  await cancel.click()
  await expect(dialog.getByText('interrupted', { exact: true })).toBeVisible({ timeout: 15_000 })
  await closeAndCheckProcesses()
})
