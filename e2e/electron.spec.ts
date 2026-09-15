import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  app = await electron.launch({
    args: [
      join(process.cwd(), 'out/main/index.js'),
      '--disable-gpu',
      `--user-data-dir=${userData}`
    ],
    env: { ...process.env, APPDATA: userData, LOCALAPPDATA: userData, XDG_CONFIG_HOME: userData }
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

async function createProject(): Promise<void> {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(process.cwd())
  await dialog.getByRole('button', { name: 'Create' }).click()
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

test('built app exposes the Project Conversation without renderer execution authority', async () => {
  expect(
    await page.evaluate(() => ({
      conversations: typeof window.api.conversations.request,
      ipc: typeof (window as unknown as { electron?: { ipcRenderer?: unknown } }).electron
        ?.ipcRenderer,
      process: typeof (window as unknown as { process?: unknown }).process,
      require: typeof (window as unknown as { require?: unknown }).require
    }))
  ).toEqual({
    conversations: 'function',
    ipc: 'undefined',
    process: 'undefined',
    require: 'undefined'
  })

  await createProject()
  await page.getByRole('button', { name: /E2E project/ }).click()

  await page.getByRole('button', { name: 'Open Conversation' }).click()

  await expect(page.getByRole('heading', { name: 'E2E project Conversation' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeVisible()
  await expect(send).toHaveCSS('color', 'rgb(184, 184, 192)')
})

test('top-level Chat locks its Project and reopens the same Conversation from the Project', async () => {
  await createProject()
  await page.getByRole('button', { name: 'Conversations' }).click()

  const project = page.getByRole('combobox', { name: 'Project' })
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeDisabled()
  await project.click()
  await page.getByRole('option', { name: 'E2E project' }).click()

  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Retained route history')
  await send.click()
  await expect(project).toBeDisabled()

  await page.getByRole('button', { name: 'Return to My Projects' }).click()
  await page.getByRole('button', { name: /E2E project/ }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
  await expect(page.locator('p').getByText('Retained route history', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Retained route history/ })).toHaveCSS(
    'background-color',
    'rgb(44, 44, 51)'
  )

  await page.getByRole('button', { name: 'View Project Board' }).click()
  await page.getByRole('button', { name: 'Return to My Projects' }).click()
  await page.getByRole('button', { name: 'Conversations' }).click()
  await expect(page.getByRole('combobox', { name: 'Project' })).toBeDisabled()
  await expect(page.locator('p').getByText('Retained route history', { exact: true })).toBeVisible()
})
