import { mkdir, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { PERSISTENCE_SCHEMA_VERSION } from '../src/main/persistence/schemas'
import { createWorkItemTimelineEntry } from '../src/shared/workItems/workItemTimeline'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { createRepository, git, writeFiles } from './support/repository'
import { createProject } from './support/steps'

test('only visible Changes panels poll and provider state stays event driven', async () => {
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  const counts = (): Promise<{ changes: number; providers: number }> =>
    page.evaluate(async () => {
      const reply = await window.api.performance.request({ action: 'snapshot' })
      if (!reply.ok) throw new Error(reply.error)
      const { counters } = reply.snapshot.main
      return {
        changes: counters['ipc.request.workspace-tools:request.changes'] ?? 0,
        providers: counters['ipc.request.providers:request.state'] ?? 0
      }
    })
  const idle = async (): Promise<void> => {
    const before = await counts()
    await page.waitForTimeout(3300)
    expect(await counts()).toEqual(before)
  }
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  await idle()
  const before = await counts()
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await expect.poll(async () => (await counts()).changes).toBeGreaterThan(before.changes)
  await page.getByRole('button', { name: 'Hide right side bar (Ctrl+Alt+B)' }).click()
  await idle()
  const closed = await counts()
  await page.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await expect.poll(async () => (await counts()).changes).toBeGreaterThan(closed.changes)
})

test('a failed check keeps the changed files and is reported once', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900))
  const repository = await createRepository({ 'one.txt': 'one\n', 'two.txt': 'two\n' })
  await createProject(repository)
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await expect(right.getByText('No unstaged changes.')).toBeVisible()

  await writeFiles(repository, { 'one.txt': '1\n', 'two.txt': '2\n' })
  git(repository, 'add', 'two.txt')
  const show = async (scope: string): Promise<void> => {
    await right.getByRole('combobox', { name: 'Diff scope' }).click()
    await page.getByRole('option', { name: scope, exact: true }).click()
  }
  const two = right.getByRole('group', { name: 'Git diff for two.txt' })
  await show('Staged')
  await expect(two).toBeVisible()
  await show('Unstaged')
  const one = right.getByRole('group', { name: 'Git diff for one.txt' })
  await expect(one).toContainText('+1')
  await one.getByText('one.txt').click()
  const removed = one.locator('code').getByText('one', { exact: true })
  await expect(removed).toBeVisible()

  const index = join(repository, '.git/index')
  await rename(index, `${index}.kept`)
  await writeFile(index, 'broken')
  const failure = right.getByRole('alert')
  await expect(failure).toContainText('index file smaller than expected')
  await expect(failure).toContainText('Last checked at')
  // Two more checks change nothing.
  await page.waitForTimeout(6500)
  await expect(failure).toHaveCount(1)
  await expect(removed).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/failed-check.png') })
  const occurrences = (): Promise<number[]> =>
    page.evaluate(async () => {
      const { reports } = await window.api.diagnostics.request({ action: 'state' })
      return reports.map((report) => report.occurrences)
    })
  await show('Staged')
  await expect(failure).toContainText('Last checked at')
  await expect(two).toBeVisible()
  expect(await occurrences()).toEqual([1])
  await show('Unstaged')
  await expect(one).toBeVisible()

  await rename(`${index}.kept`, index)
  await failure
    .getByRole('button', { name: 'Try again', exact: true })
    .click()
    // The next automatic check can come first.
    .catch(() => {})
  await expect(failure).toHaveCount(0)
  await expect(one).toBeVisible()

  await writeFiles(repository, { 'one.txt': 'one\n' })
  await expect(right.getByText('No unstaged changes.')).toBeVisible()
  await right.getByRole('button', { name: 'Staged has 1 file.', exact: true }).click()
  await expect(two).toBeVisible()
})

test('right sidebar tabs can be reordered without changing the active panel', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900))
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  const tabs = right.getByRole('tab')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  const changes = right.getByRole('tab', { name: 'Changes', exact: true })
  const task = right.getByRole('tab', { name: 'Task context', exact: true })
  const resize = await page.getByRole('separator', { name: 'Resize right side bar' }).boundingBox()
  if (!resize) throw new Error('Sidebar resize handle must be visible')
  await page.mouse.move(resize.x + resize.width / 2, resize.y + 80)
  await page.mouse.down()
  await page.mouse.move(resize.x - 200, resize.y + 80)
  await page.mouse.up()
  const target = await task.boundingBox()
  if (!target) throw new Error('Task tab must be visible')
  await changes.dragTo(task, { targetPosition: { x: target.width - 2, y: 12 } })
  await expect(tabs).toHaveText(['Files', 'Task context', 'Changes'])
  await expect(right.getByRole('tab', { name: 'Files', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(right.getByRole('button', { name: 'package.json', exact: true })).toBeVisible()
  await changes.focus()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(tabs).toHaveText(['Files', 'Changes', 'Task context'])
  await page.getByRole('button', { name: 'Hide right side bar (Ctrl+Alt+B)' }).click()
  await page.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await expect(tabs).toHaveText(['Files', 'Changes', 'Task context'])
  await changes.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close tabs to the right', exact: true }).click()
  await expect(tabs).toHaveText(['Files', 'Changes'])
})

test('adding an open supporting tab selects it without creating duplicates', async () => {
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  for (const title of ['Changes', 'Files', 'Task context', 'Browser', 'Browser']) {
    await right.getByRole('button', { name: 'Add supporting tab' }).click()
    await page.getByRole('menuitem', { name: title, exact: true }).click()
    const tab = right.getByRole('tab', { name: title, exact: true })
    await expect(tab).toHaveCount(1)
    await expect(tab).toHaveAttribute('aria-selected', 'true')
  }
  await expect(right.getByRole('tab')).toHaveText(['Changes', 'Files', 'Task context', 'Browser'])
  await right.getByRole('button', { name: 'Close Changes', exact: true }).click()
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Changes', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toHaveCount(1)
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
})

test('workspace folders expand inline and start collapsed', async () => {
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  const src = right.getByRole('button', { name: 'src', exact: true })
  const renderer = right.getByRole('button', { name: 'renderer', exact: true })
  await expect(src).toHaveAttribute('aria-expanded', 'false')
  await expect(renderer).toHaveCount(0)
  await src.click()
  await expect(src).toHaveAttribute('aria-expanded', 'true')
  await expect(renderer).toHaveAttribute('aria-expanded', 'false')
  await expect(right.getByRole('button', { name: 'package.json', exact: true })).toBeVisible()
  await src.click()
  await expect(renderer).toHaveCount(0)
  const refresh = right.getByRole('button', { name: 'Refresh files', exact: true })
  await expect(refresh).toHaveText('')
  await refresh.click()
  await expect(src).toHaveAttribute('aria-expanded', 'false')
})

test('middle click closes active and inactive right sidebar tabs', async () => {
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await restoreProjectConversation(page)
  const changes = right.getByRole('tab', { name: 'Changes', exact: true })
  const files = right.getByRole('tab', { name: 'Files', exact: true })
  await changes.click()
  await files.click({ button: 'middle' })
  await expect(files).toHaveCount(0)
  await expect(changes).toHaveAttribute('aria-selected', 'true')
  await changes.click({ button: 'middle' })
  await expect(changes).toHaveCount(0)
  await right.getByRole('tab', { name: 'Task context', exact: true }).click({ button: 'middle' })
  await expect(right.getByRole('tab')).toHaveCount(0)
  await expect(right.getByRole('button', { name: 'Add supporting tab' })).toBeVisible()
})

test('closing right sidebar tabs keeps the workspace mounted', async () => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('button', { name: 'Close Overview', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Overview', exact: true })).toHaveCount(0)
  await expect(right.getByRole('button', { name: 'Add supporting tab' })).toBeVisible()
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  await restoreProjectConversation(page)
  for (const title of ['Files', 'Changes', 'Task context']) {
    await right.getByRole('tab', { name: title, exact: true }).click()
    if (title === 'Files')
      await expect(right.getByRole('button', { name: 'package.json', exact: true })).toBeVisible()
    if (title === 'Changes') {
      await right.getByText('Changes by turn', { exact: true }).click()
      await expect(right.getByText('No recorded changes yet.', { exact: true })).toBeVisible()
    }
    if (title === 'Task context')
      await expect(right.getByRole('button', { name: 'Open Work Item', exact: true })).toHaveCount(
        0
      )
    await right.getByRole('button', { name: `Close ${title}`, exact: true }).click()
    await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  }
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Changes', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toBeVisible()
  await right.getByRole('tab', { name: 'Changes', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close all tabs', exact: true }).click()
  await expect(right.getByRole('tab')).toHaveCount(0)
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'package.json', exact: true }).click()
  await page.getByRole('button', { name: 'Hide right side bar (Ctrl+Alt+B)' }).click()
  await page.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await right.getByRole('button', { name: 'Close preview', exact: true }).click()
  await right.getByRole('tab', { name: 'Files', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  expect(errors).toEqual([])
})

test('right sidebar switches from task conversation changes to Kanban overview', async () => {
  await closeApp()
  const projectId = randomUUID()
  const workItemId = randomUUID()
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      ideas: [],
      projects: [
        {
          id: projectId,
          name: 'Sidebar project',
          description: '',
          color: 'var(--color-foreground)',
          repositoryLocation: process.cwd()
        }
      ],
      workItems: [
        {
          id: workItemId,
          projectId,
          name: 'Review item',
          description: '',
          assistanceMode: false,
          ordering: 0,
          timeline: [
            createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created' }),
            createWorkItemTimelineEntry({
              type: 'moved_to_review',
              description: 'Ready for review'
            })
          ]
        }
      ],
      conversations: [
        {
          id: conversationId,
          projectId,
          workItemId,
          title: 'Task conversation',
          titleIsCustom: true,
          turns: [
            {
              id: turnId,
              messages: [
                { id: randomUUID(), role: 'user', content: 'Change the file', createdAt: now }
              ],
              activities: [],
              status: 'completed',
              error: null,
              createdAt: now,
              updatedAt: now,
              diff: 'diff --git a/example.txt b/example.txt\n--- a/example.txt\n+++ b/example.txt\n@@ -1 +1 @@\n-before\n+after\n'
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
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Task conversation' }).click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await right.getByText('Changes by turn', { exact: true }).click()
  await right.getByRole('button', { name: 'Open changes from turn 1' }).click()
  await expect(right.getByText('after', { exact: true })).toBeVisible()
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await right.getByRole('button', { name: 'Open changes from turn 1' }).click()
  await expect(right.getByRole('tab', { name: 'Turn 1 diff', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await right.getByRole('tab', { name: 'Task context', exact: true }).click()
  await expect(right).toContainText('Review item')
  await expect(right).toContainText('review')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'package.json', exact: true }).click()
  await expect(right.getByRole('tabpanel')).toContainText('"name": "cubit"')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'AGENTS.md', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'package.json', exact: true })).toHaveCount(1)
  await expect(right.getByRole('tab', { name: 'AGENTS.md', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await right.getByRole('tab', { name: 'package.json', exact: true }).click()
  await expect(right.getByRole('tabpanel')).toContainText('"name": "cubit"')
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await expect(page.getByRole('menuitem', { name: /Terminal/ })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Agents', exact: true }).click()
  await expect(right.getByText('No agent activity yet.')).toBeVisible()
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Browser', exact: true }).click()
  const browserServer = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<h1>Sidebar browser fixture</h1>')
  })
  browserServer.listen(0, '127.0.0.1')
  await once(browserServer, 'listening')
  const address = browserServer.address()
  if (!address || typeof address === 'string') throw new Error('Browser fixture has no address.')
  const browserUrl = `http://127.0.0.1:${address.port}`
  try {
    await right.getByRole('textbox', { name: 'Browser address' }).fill(browserUrl)
    await right.getByRole('button', { name: 'Go', exact: true }).click()
    await expect
      .poll(async () =>
        app!.evaluate(async ({ webContents }, url) => {
          const guest = webContents
            .getAllWebContents()
            .find(
              (contents) => contents.getType() === 'webview' && contents.getURL().startsWith(url)
            )
          if (!guest) return null
          return guest.executeJavaScript(
            '({ text: document.body.innerText, api: typeof window.api, process: typeof process })'
          )
        }, browserUrl)
      )
      .toEqual({ text: 'Sidebar browser fixture', api: 'undefined', process: 'undefined' })
    await right.getByRole('textbox', { name: 'Browser address' }).fill('file:///C:/Windows/win.ini')
    await right.getByRole('button', { name: 'Go', exact: true }).click()
    await expect(right.getByRole('alert')).toHaveText('Enter an HTTP or HTTPS address.')
  } finally {
    browserServer.closeAllConnections()
    await new Promise<void>((resolve) => browserServer.close(() => resolve()))
  }
  await right.getByRole('tab', { name: 'Agents', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close tabs to the right', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Browser', exact: true })).toHaveCount(0)
  await expect(right.getByRole('tab', { name: 'package.json', exact: true })).toHaveCount(1)
  await page.screenshot({ path: test.info().outputPath('chat-sidebar.png') })
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'Sidebar project', exact: true })
    .last()
    .click()
  await expect(right.getByRole('tab', { name: 'Task context', exact: true })).toHaveCount(0)
  await expect(right.getByRole('tab', { name: 'Turn 1 diff', exact: true })).toHaveCount(0)
  await expect(right.getByLabel('Review Work Items')).toHaveText('1')
  await page.screenshot({ path: test.info().outputPath('kanban-sidebar.png') })
})

test('supporting tabs retain context and provide scrollbar-free overflow navigation', async () => {
  await createProject()
  const navigation = page.getByRole('complementary', { name: 'Main navigation' })
  await navigation.getByRole('button', { name: 'E2E project', exact: true }).last().click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Browser', exact: true }).click()
  const strip = right.getByRole('tablist', { name: 'Right sidebar tabs' })
  await expect(strip).toHaveCSS('scrollbar-width', 'none')
  await expect(right.getByRole('button', { name: 'Scroll tabs left' })).toBeEnabled()
  const previousScroll = await strip.evaluate((element) => element.scrollLeft)
  await right.getByRole('button', { name: 'Scroll tabs left' }).click()
  await expect
    .poll(() => strip.evaluate((element) => element.scrollLeft))
    .toBeLessThan(previousScroll)
  await right.getByRole('button', { name: 'Scroll tabs right' }).click()
  await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
  await strip.hover()
  await page.mouse.wheel(0, -1000)
  await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBe(0)
  const mainTabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await mainTabs.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await expect(right.getByRole('tab')).toHaveText(['Overview'])
  await mainTabs.getByRole('tab', { name: /New conversation/ }).click()
  await expect(right.getByRole('tab', { name: 'Browser', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(right.getByRole('tab')).toHaveCount(4)
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect
    .poll(() => right.getByRole('tablist').evaluate((element) => element.scrollLeft))
    .toBe(0)
})

test('the window refuses other pages and embedded content outside the sandboxed browser', async () => {
  const url = page.url()
  await page.evaluate(() => {
    const attach = (src: string, partition: string): void => {
      const view = document.createElement('webview')
      view.setAttribute('src', src)
      view.setAttribute('partition', partition)
      document.body.append(view)
    }
    attach('file:///', 'supporting-browser')
    attach('https://cubit.invalid/', 'persist:other')
    document.body.dataset.original = 'true'
    // Attaches, which shows that the refusals above had their turn.
    attach('http://127.0.0.1:1/', 'supporting-browser')
  })
  const embedded = (): Promise<number> =>
    app!.evaluate(
      ({ webContents }) =>
        webContents.getAllWebContents().filter((contents) => contents.getType() === 'webview')
          .length
    )
  await expect.poll(embedded).toBe(1)

  await page.evaluate(() => window.open('file:///'))
  // Playwright waits for a refused navigation without end, so the main process looks at the window.
  const shown = (): Promise<{ urls: string[]; retained: boolean }> =>
    app!.evaluate(async ({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows()
      return {
        urls: windows.map(({ webContents }) => webContents.getURL()),
        retained: await windows[0].webContents.executeJavaScript(
          `document.body.dataset.original === 'true'`
        )
      }
    })
  await app!.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]
    const attempted = new Promise((resolve) => webContents.once('will-navigate', resolve))
    await webContents.executeJavaScript("location.assign('https://cubit.invalid/')")
    await attempted
  })
  expect(await shown()).toEqual({ urls: [url], retained: true })
  expect(await embedded()).toBe(1)
})
