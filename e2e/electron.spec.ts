import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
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

test('Conversation renders safe GFM and keyboard-expandable activity', async () => {
  await app?.close()
  const projectId = randomUUID()
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: { major: 2, minor: 0 },
      projects: [
        {
          id: projectId,
          name: 'Markdown project',
          description: '',
          color: 'var(--color-foreground)',
          repositoryLocation: process.cwd()
        }
      ],
      workItems: [],
      conversations: [
        {
          id: conversationId,
          projectId,
          title: 'Safe output',
          titleIsCustom: false,
          turns: [
            {
              id: turnId,
              messages: [
                { id: randomUUID(), role: 'user', content: 'Show Markdown', createdAt: now },
                {
                  id: randomUUID(),
                  role: 'assistant',
                  content:
                    '| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n\n[safe](https://example.com) [unsafe](javascript:alert(1)) [path](src/main.ts)\n\n<script>alert(1)</script>',
                  createdAt: now
                }
              ],
              activities: [
                {
                  id: randomUUID(),
                  providerItemId: 'command',
                  type: 'command',
                  status: 'completed',
                  title: 'pnpm test',
                  detail: 'passing',
                  createdAt: now,
                  updatedAt: now
                }
              ],
              status: 'completed',
              error: null,
              createdAt: now,
              updatedAt: now
            }
          ],
          selectedTurnId: turnId,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now,
          provider: { threadId: 'thread', turnId: 'turn' }
        }
      ]
    })
  )
  app = await electron.launch({
    args: [
      join(process.cwd(), 'out/main/index.js'),
      '--disable-gpu',
      `--user-data-dir=${userData}`
    ],
    env: { ...process.env, APPDATA: userData, LOCALAPPDATA: userData, XDG_CONFIG_HOME: userData }
  })
  page = await app.firstWindow()

  await page.getByRole('button', { name: 'Markdown project', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Markdown project Conversation' })).toBeVisible()
  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeChecked()
  await expect(page.getByRole('link', { name: 'safe' })).toHaveAttribute(
    'href',
    'https://example.com'
  )
  await expect(page.locator('.assistant-markdown a')).toHaveCount(1)
  await expect(page.getByText(/unsafe path/)).toBeVisible()
  await expect(page.locator('.assistant-markdown script')).toHaveCount(0)
  await expect(page.getByText('alert(1)')).toHaveCount(0)

  const activity = page.getByText('pnpm test')
  await expect(page.getByText('passing')).not.toBeVisible()
  await activity.press('Enter')
  await expect(page.getByText('passing')).toBeVisible()
})
