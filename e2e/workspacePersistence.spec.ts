import { expect, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { app, launchApp, page, test, userData } from './support/app'
import {
  createIdea,
  createProject,
  createWorkItem,
  editIdeaSpecification,
  openInboxMenu,
  topMenuAction
} from './support/steps'

test('floating windows move drafts, share project changes, restore sessions and protect closing', async () => {
  await createWorkItem('Floating item')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Floating draft')
  await page.getByRole('tab', { name: 'Floating item', exact: true }).click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const floating = await opened
  await floating.waitForLoadState('domcontentloaded')
  await expect(floating.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Floating draft'
  )
  await expect(page.getByRole('tab', { name: 'Floating item', exact: true })).toHaveCount(0)
  await floating.getByRole('textbox', { name: 'Name', exact: true }).focus()
  await floating.getByRole('textbox', { name: 'Name', exact: true }).blur()
  await expect(page.getByText('Floating draft', { exact: true }).first()).toBeVisible()
  await floating.getByRole('tab', { name: 'Floating draft', exact: true }).click()
  await floating.getByRole('textbox', { name: 'Name', exact: true }).fill('Restored floating draft')
  await app!.close()
  await launchApp()
  await expect.poll(() => app!.windows().length).toBe(2)
  const restored = app!.windows().find((window) => window.url().includes('#workspace='))!
  await expect(restored.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Restored floating draft'
  )
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.webContents.getURL().includes('#workspace='))!
      .close()
  )
  await expect(restored.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await restored.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(app!.windows().length).toBe(2)
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.webContents.getURL().includes('#workspace='))!
      .close()
  )
  await restored.getByRole('radio', { name: 'Discard', exact: true }).check()
  await restored.getByRole('button', { name: 'Close window', exact: true }).click()
  await expect.poll(() => app!.windows().length).toBe(1)
  await page.getByRole('main').getByText('Floating draft', { exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Floating draft'
  )
  await expect(page.getByText('· Unsaved changes', { exact: true })).toHaveCount(0)
})

test('a message and a specification kept from a closed floating window open in the main window', async () => {
  await createIdea('Replace passwords', 'Passkeys')
  await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const record = { id: crypto.randomUUID(), number: 1, sources: [] }
    const reply = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId: state.ideas[0].id,
      baseRevisionId: null,
      content: {
        problem: 'Passwords are reused',
        intendedBehavior: 'Sign in with a passkey',
        constraints: '',
        nonGoals: '',
        decisionIds: [],
        sources: [],
        requirements: [
          {
            ...record,
            text: 'Offer passkeys',
            acceptanceCriteria: [{ ...record, id: crypto.randomUUID(), text: 'Works offline' }],
            decisionIds: [],
            questionIds: []
          }
        ]
      }
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Compare the options')
  const tab = page.getByRole('tab', { name: 'Passkeys', exact: true })
  await tab.dblclick()
  await tab.click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const floating = await opened
  await expect(floating.getByRole('textbox', { name: 'Message', exact: true })).toHaveText(
    'Compare the options'
  )
  await expect(tab).toHaveCount(0)
  // A floating window can hide its supporting panel, so this uses the button of the Conversation.
  await floating.getByRole('tabpanel').getByRole('button', { name: 'Open specification' }).click()
  await editIdeaSpecification(floating)
  await floating.getByRole('textbox', { name: 'Constraints', exact: true }).fill('No new packages')
  // Without its problem, the specification cannot be saved.
  await floating.getByRole('textbox', { name: 'Problem', exact: true }).fill('')
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.webContents.getURL().includes('#workspace='))!
      .close()
  )
  const dialog = floating.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await expect(dialog).toContainText('1 tab closing. 2 drafts need a decision.')
  await dialog.getByRole('button', { name: 'Save all locally', exact: true }).click()
  await expect(dialog.getByRole('status').locator(':scope > *')).toHaveText([
    '0 to save',
    '2 to keep as drafts',
    '0 to discard',
    '0 to upload'
  ])
  await dialog.getByRole('button', { name: 'Close window', exact: true }).click()
  await expect.poll(() => app!.windows().length).toBe(1)
  await page
    .getByRole('region', { name: 'Ideas', exact: true })
    .getByRole('button', { name: /Passkeys/ })
    .click()
  await editIdeaSpecification()
  await expect(page.getByRole('textbox', { name: 'Problem', exact: true })).toHaveValue('')
  await expect(page.getByRole('textbox', { name: 'Constraints', exact: true })).toHaveValue(
    'No new packages'
  )
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveText(
    'Compare the options'
  )
})

function workItemPanes(window: Page): Locator {
  return window
    .getByRole('tabpanel')
    .filter({ has: window.getByRole('region', { name: 'Work item details', exact: true }) })
}

test('two groups share unsaved edits without moving either reader', async () => {
  await createWorkItem('Fix login')
  await page.getByRole('tab', { name: 'Fix login', exact: true }).dblclick()
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  const unsavedLabel = '· Unsaved changes'
  await description.fill(Array.from({ length: 60 }, (_, index) => `Step ${index}`).join('\n'))
  await expect(page.getByText(unsavedLabel, { exact: true })).toBeVisible()
  // Finish saving the setup text before editing another field of the shared draft.
  await description.blur()
  await expect(page.getByText(unsavedLabel, { exact: true })).toHaveCount(0)
  await page.keyboard.press('Control+Backslash')
  const panes = workItemPanes(page)
  await expect(panes).toHaveCount(2)
  const [left, right] = [panes.nth(0), panes.nth(1)]
  const nameIn = (pane: Locator): Locator =>
    pane.getByRole('textbox', { name: 'Name', exact: true })
  const descriptionIn = (pane: Locator): Locator =>
    pane.getByRole('textbox', { name: 'Description', exact: true })
  const unsavedIn = (pane: Locator): Locator => pane.getByText(unsavedLabel, { exact: true })
  await expect(descriptionIn(right)).toContainText('Step 59')

  await nameIn(left).fill('Fix sign-in')
  await expect(nameIn(right)).toHaveValue('Fix sign-in')
  await expect(unsavedIn(left)).toBeVisible()
  await expect(unsavedIn(right)).toBeVisible()
  await nameIn(left).blur()
  await expect(panes.getByText(unsavedLabel, { exact: true })).toHaveCount(0)

  await right.hover()
  await page.mouse.wheel(0, 400)
  await expect.poll(() => right.evaluate((element) => element.scrollTop)).toBeGreaterThan(100)
  await descriptionIn(right).getByText('Step 20', { exact: true }).click()
  await page.keyboard.press('End')
  const scrolled = await Promise.all(
    [left, right].map((pane) => pane.evaluate((element) => element.scrollTop))
  )
  await page.keyboard.type(' from the right')
  await expect(descriptionIn(left)).toContainText('Step 20 from the right')
  await expect(unsavedIn(left)).toBeVisible()
  expect(
    await Promise.all([left, right].map((pane) => pane.evaluate((element) => element.scrollTop)))
  ).toEqual(scrolled)
  await expect(descriptionIn(right)).toBeFocused()

  await nameIn(left).fill('')
  await nameIn(left).blur()
  await expect(left.getByRole('alert')).toContainText('Work item name is required')
  await expect(unsavedIn(left)).toBeVisible()
  await expect(unsavedIn(right)).toBeVisible()
  await nameIn(right).fill('Fix sign-in again')
  await nameIn(right).blur()
  await expect(unsavedIn(left)).toHaveCount(0)
  await expect(unsavedIn(right)).toHaveCount(0)
  await expect(nameIn(left)).toHaveValue('Fix sign-in again')
})

test('a floating window and the main window restore one shared draft', async () => {
  await createWorkItem('Fix login')
  await page.getByRole('tab', { name: 'Fix login', exact: true }).dblclick()
  await page.getByRole('tab', { name: 'Fix login', exact: true }).click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await opened
  const expectBothEdits = async (window: Page): Promise<void> => {
    await expect(window.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
      'Fix sign-in'
    )
    await expect(window.getByRole('textbox', { name: 'Description', exact: true })).toHaveText(
      'Fix: Expired sessions'
    )
    await expect(window.getByText('· Unsaved changes', { exact: true })).toBeVisible()
  }
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  const floatingDescription = floating.getByRole('textbox', { name: 'Description', exact: true })
  await description.click()
  await page.keyboard.type('Expired')
  await expect(floatingDescription).toHaveText('Expired')
  // Text added in front of the cursor of the other window must not move that cursor.
  await floatingDescription.click()
  await floating.keyboard.press('Home')
  await floating.keyboard.type('Fix: ')
  await expect(description).toHaveText('Fix: Expired')
  await page.keyboard.type(' sessions')
  await expect(floatingDescription).toHaveText('Fix: Expired sessions')
  await floating.getByRole('textbox', { name: 'Name', exact: true }).fill('Fix sign-in')
  await expectBothEdits(page)
  await expectBothEdits(floating)
  await app!.close()
  await launchApp()
  await expect.poll(() => app!.windows().length).toBe(2)
  for (const window of app!.windows()) await expectBothEdits(window)
})

/** Keeps the next window from loading until `releaseWindow` runs in the main process. */
async function holdNextWindow(): Promise<void> {
  await app!.evaluate(({ app }) => {
    app.once('browser-window-created', (_event, window) => {
      const load = window.loadFile.bind(window)
      window.loadFile = async (...args) => {
        Object.assign(globalThis, {
          releaseWindow: () => (window.isDestroyed() ? undefined : load(...args))
        })
      }
    })
  })
}

async function releaseWindow(): Promise<void> {
  await expect
    .poll(() =>
      app!.evaluate(
        () => typeof (globalThis as unknown as { releaseWindow?: unknown }).releaseWindow
      )
    )
    .toBe('function')
  await app!.evaluate(() =>
    (globalThis as unknown as { releaseWindow: () => Promise<void> | undefined }).releaseWindow()
  )
}

const openWindowCount = (): Promise<number> =>
  app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)

async function detachDraft(): Promise<Page> {
  await createWorkItem('Returning item')
  const opened = app!.waitForEvent('window')
  await moveIntoNewWindow('Returning item')
  const floating = await opened
  await expect(page.getByRole('tab', { name: 'Returning item', exact: true })).toHaveCount(0)
  await floating.getByRole('textbox', { name: 'Name', exact: true }).fill('Returning draft')
  return floating
}

test('return restores the closed main window before adding the unsaved tab', async () => {
  const floating = await detachDraft()
  const previous = await page
    .getByRole('tablist', { name: 'Workspace tabs' })
    .getByRole('tab')
    .allTextContents()
  expect(previous.length).toBeGreaterThan(0)
  await page.close()
  const opened = app!.waitForEvent('window')
  await floating.getByRole('button', { name: 'Return to Main Window' }).click()
  const main = await opened
  await expect(main.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Returning draft'
  )
  const tabs = main.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')
  await expect(tabs).toHaveCount(previous.length + 1)
  expect((await tabs.allTextContents()).slice(0, -1)).toEqual(previous)
  await expect.poll(openWindowCount).toBe(1)
})

test('opening the main window twice during startup leaves the draft in its floating window', async () => {
  const floating = await detachDraft()
  await page.close()
  await holdNextWindow()
  const open = floating.getByRole('button', { name: 'Open Main Window' })
  await open.dblclick()
  await expect.poll(openWindowCount).toBe(2)
  await releaseWindow()
  await open.click()
  await expect.poll(openWindowCount).toBe(2)
  await expect(floating.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Returning draft'
  )
})

test('closing the destination during a return leaves the floating draft intact', async () => {
  const floating = await detachDraft()
  await page.close()
  await holdNextWindow()
  await floating.getByRole('button', { name: 'Return to Main Window' }).click()
  await expect.poll(openWindowCount).toBe(2)
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((win) => !win.isVisible())
      ?.destroy()
  )
  await expect(floating.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(floating.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Returning draft'
  )
})

async function moveIntoNewWindow(name: string): Promise<void> {
  await page.getByRole('tab', { name, exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
}

test('returning selected copies keeps separate tabs for the same records', async () => {
  await createWorkItem('Copied item')
  await page.getByRole('tab', { name: 'Copied item', exact: true }).dblclick()
  await openInboxMenu()
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')
  await expect(tabs).toHaveCount(3)
  const order = await tabs.allTextContents()
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).click()
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy Group into New Window', exact: true }).click()
  const floating = await opened
  const copies = floating.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')
  await copies.first().click()
  await copies.last().click({ modifiers: ['Control'] })
  await copies.first().click({ button: 'right' })
  await floating.getByRole('menuitem', { name: 'Return to Main Window' }).click()
  await expect(copies).toHaveText([order[1]])
  await expect(tabs).toHaveText([...order, order[0], order[2]])
  await floating.getByRole('button', { name: 'Application menu', exact: true }).click()
  await floating.getByRole('menuitem', { name: 'File', exact: true }).hover()
  await expect(floating.getByRole('menuitem', { name: 'Close Window', exact: true })).toBeVisible()
  await floating.getByRole('menuitem', { name: 'Return to Main Window' }).click()
  await expect(tabs).toHaveText([...order, order[0], order[2], order[1]])
  await expect.poll(openWindowCount).toBe(1)
})

test('a moved group keeps its tab order and active tab', async () => {
  await createWorkItem('Grouped item')
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')
  await tabs.filter({ hasText: 'Grouped item' }).dblclick()
  await openInboxMenu()
  await page.getByRole('button', { name: 'All Ideas', exact: true }).dblclick()
  await expect(tabs).toHaveCount(4)
  const order = await tabs.allTextContents()
  await tabs.nth(2).click()
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).click()
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Move Group into New Window', exact: true }).click()
  const floating = await opened
  const moved = floating.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')
  await expect(moved).toHaveText(order)
  await expect(moved.nth(2)).toHaveAttribute('aria-selected', 'true')
  await expect(tabs).toHaveCount(0)
  await moved.nth(3).click({ button: 'right' })
  await floating.getByRole('menuitem', { name: 'Return to Main Window' }).click()
  await expect(moved).toHaveCount(3)
  await expect(tabs).toHaveText([order[3]])
  await floating.getByRole('button', { name: 'Return to Main Window' }).click()
  await expect(tabs).toHaveText([order[3], ...order.slice(0, 3)])
  await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true')
  await expect.poll(openWindowCount).toBe(1)
})

test('a window that fails to load keeps the originals, and Retry leaves one copy', async () => {
  await createWorkItem('Failing item')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Failing draft')
  await app!.evaluate(({ app }) => {
    app.once('browser-window-created', (_event, window) => {
      window.loadFile = () => window.loadURL('file:///missing-cubit-page.html').catch(() => {})
    })
  })
  await moveIntoNewWindow('Failing item')
  const notice = page.getByRole('alert').filter({ hasText: 'The new window could not load.' })
  await expect(notice).toContainText('Could not move Failing draft to a new window.')
  await expect(name).toHaveValue('Failing draft')
  expect(await openWindowCount()).toBe(1)
  await name.fill('Edited after failure')
  await holdNextWindow()
  await notice.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(notice).toHaveCount(0)
  await expect(page.getByText(/^Moving .+ to a new window$/)).toBeVisible()
  const opened = app!.waitForEvent('window')
  await releaseWindow()
  const floating = await opened
  await expect(floating.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Edited after failure'
  )
  await expect(
    floating.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')
  ).toHaveCount(1)
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab', { name: /fail/i })
  ).toHaveCount(0)
  expect(await openWindowCount()).toBe(2)
})

test('a canceled transfer moves nothing even if its window finishes later', async () => {
  await createWorkItem('Canceled item')
  await holdNextWindow()
  await moveIntoNewWindow('Canceled item')
  const notice = page.getByText('Moving Canceled item to a new window')
  await expect(notice).toBeVisible()
  await expect.poll(openWindowCount).toBe(2)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(notice).toHaveCount(0)
  await expect.poll(openWindowCount).toBe(1)
  await releaseWindow()
  await expect(page.getByRole('tab', { name: 'Canceled item', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Canceled item'
  )
  expect(await openWindowCount()).toBe(1)
})

test('other tabs stay usable and edits typed during a transfer arrive', async () => {
  await createWorkItem('Slow item')
  await page.getByRole('tab', { name: 'Slow item', exact: true }).dblclick()
  await holdNextWindow()
  await moveIntoNewWindow('Slow item')
  await expect.poll(openWindowCount).toBe(2)
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Typed while moving')
  await page.getByRole('tab', { name: 'Slow item', exact: true }).click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Close', exact: true })).toBeDisabled()
  await expect(
    page.getByRole('menuitem', { name: 'Move into New Window', exact: true })
  ).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('button', { name: 'New Work Item' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Typed elsewhere')
  const opened = app!.waitForEvent('window')
  await releaseWindow()
  const floating = await opened
  await expect(floating.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Typed while moving'
  )
  await expect(page.locator('[aria-label="Workspace tabs"] [data-workbench-tab]')).toHaveCount(1)
  await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Typed elsewhere'
  )
})

test('floating transfers wait for attachments before moving the conversation draft', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Keep the pending attachment')
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob): void {
      Object.assign(window, { finishAttachmentRead: () => read.call(this, blob) })
    }
  })
  await page.locator('input[type=file]').setInputFiles({
    name: 'pending.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Do not lose this attachment')
  })
  await expect(page.getByText('pending.txt', { exact: true })).toBeVisible()
  const tab = page.getByRole('tab', { name: /New conversation/ })
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Wait for attachments to finish reading')
  expect(app!.windows()).toHaveLength(1)
  await expect(tab).toBeVisible()
  await page.evaluate(() => {
    ;(window as unknown as { finishAttachmentRead: () => void }).finishAttachmentRead()
  })
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  await tab.click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const floating = await opened
  await expect(floating.getByText('pending.txt', { exact: true })).toBeVisible()
  await expect(floating.getByRole('textbox', { name: 'Message', exact: true })).toContainText(
    'Keep the pending attachment'
  )
  await expect(tab).toHaveCount(0)
})

test('workspace keyboard controls reorder, split, focus groups, maximize, pin and reopen views', async () => {
  await createProject()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .press('Enter')
  await openInboxMenu()
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('Control+p')
  await expect(page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Control+PageUp')
  await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('Control+Shift+PageDown')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'Inbox',
    'E2E project'
  ])
  await page.keyboard.press('Control+Backslash')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCount(2)
  await page.keyboard.press('Control+Alt+ArrowLeft')
  await expect(page.getByRole('region', { name: 'Editor group', exact: true }).first()).toHaveClass(
    /ring-1/
  )
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('Control+ArrowRight')
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).first().getByRole('tab')
  ).toHaveText(['Inbox'])
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('m')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(1)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('m')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('Shift+Enter')
  await expect(page.locator('[aria-label="Pinned tab"]')).toHaveCount(1)
  await page.keyboard.press('Control+w')
  await page.keyboard.press('Control+Shift+t')
  await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCount(2)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('Control+Shift+Backslash')
  await expect(page.getByRole('tabpanel', { name: 'E2E project', exact: true })).toHaveCount(2)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[id$="-inner"][role="tabpanel"]')).toBeFocused()
})

test('workspace restores tab order, selection, work item drafts, scroll and panel preferences', async () => {
  await createWorkItem('Restore item')
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await strip.getByRole('tab', { name: /Restore item|Retained draft/ }).dblclick()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Retained draft')
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  await description.fill(Array.from({ length: 35 }, (_, index) => `Draft line ${index}`).join('\n'))
  const pane = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('region', { name: 'Work item details', exact: true }) })
  await pane.evaluate((element) => {
    element.scrollTop = 180
  })
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBeGreaterThan(100)
  const scroll = await pane.evaluate((element) => element.scrollTop)
  await openInboxMenu()
  await page.getByRole('button', { name: 'Expand E2E project', exact: true }).click()
  const resize = page.getByRole('separator', { name: 'Resize left side bar' })
  await resize.press('ArrowRight')
  const width = await resize.getAttribute('aria-valuenow')
  await page.keyboard.press('Control+Alt+b')
  await expect(
    page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)', exact: true })
  ).toBeDisabled()
  await strip.getByRole('tab', { name: /Restore item|Retained draft/ }).click()
  await page.keyboard.press('Control+j')
  await expect(page.getByRole('region', { name: 'Terminal panel' })).toBeVisible()
  await app!.close()
  await launchApp()
  const restoredStrip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(restoredStrip.getByRole('tab')).toHaveText([
    'E2E project',
    'Retained draft',
    'Inbox'
  ])
  await expect(
    restoredStrip.getByRole('tab', { name: /Restore item|Retained draft/ })
  ).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Retained draft'
  )
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toContainText(
    'Draft line 34'
  )
  await expect(page.getByRole('separator', { name: 'Resize left side bar' })).toHaveAttribute(
    'aria-valuenow',
    width!
  )
  await expect(page.getByRole('complementary', { name: 'Supporting panel' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Terminal panel' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Collapse E2E project', exact: true })
  ).toBeVisible()
  const restoredPane = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('region', { name: 'Work item details', exact: true }) })
  await expect.poll(() => restoredPane.evaluate((element) => element.scrollTop)).toBe(scroll)
})

test('each window restores its own panels, active group and focus', async () => {
  await createWorkItem('Floating item')
  await page.getByRole('tab', { name: 'Floating item', exact: true }).dblclick()
  await page.getByRole('tab', { name: 'E2E project', exact: true }).dblclick()
  await page.getByRole('tab', { name: 'Floating item', exact: true }).click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  let floating = await opened
  const leftHandle = (window: Page): Locator =>
    window.getByRole('separator', { name: 'Resize left side bar' })
  const rightHandle = (window: Page): Locator =>
    window.getByRole('separator', { name: 'Resize right side bar' })
  const sizes = async (window: Page): Promise<(string | null)[]> =>
    Promise.all(
      [leftHandle(window), rightHandle(window)].map((h) => h.getAttribute('aria-valuenow'))
    )

  await expect(leftHandle(floating)).toHaveAttribute('aria-valuenow', '0')
  await expect(rightHandle(floating)).toHaveAttribute('aria-valuenow', '0')
  await expect(floating.getByRole('region', { name: 'Terminal panel' })).toBeHidden()
  const original = await sizes(page)

  // Widen the tools and leave the sidebar hidden in the floating window only.
  await floating.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await rightHandle(floating).press('ArrowLeft')
  await expect(rightHandle(floating)).toHaveAttribute('aria-valuenow', '304')
  await floating.keyboard.press('Control+Backslash')
  const groups = floating.getByRole('region', { name: 'Editor group', exact: true })
  await expect(groups).toHaveCount(2)
  await floating.keyboard.press('Control+Alt+ArrowLeft')
  await expect(groups.first()).toHaveClass(/ring-1/)
  const firstPaneId = await groups.first().getAttribute('aria-owns')
  expect(firstPaneId).toBeTruthy()
  await floating
    .locator(`[id="${firstPaneId}"]`)
    .getByRole('textbox', { name: 'Name', exact: true })
    .click()
  expect(await sizes(page)).toEqual(original)

  // Focus a sidebar row in the main window, whose terminal panel stays open.
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.keyboard.press('Control+j')
  await expect(page.locator('[data-terminal-id]')).toBeVisible()
  await leftHandle(page).press('ArrowRight')
  const sidebarRow = (): Locator =>
    page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'E2E project', exact: true })
  await sidebarRow().click()
  await expect(sidebarRow()).toBeFocused()
  const changed = await sizes(page)
  expect(changed[0]).not.toBe(original[0])
  expect(await sizes(floating)).toEqual(['0', '304'])
  await expect(groups.first()).toHaveClass(/ring-1/)

  await app!.close()
  await launchApp()
  await expect.poll(() => app!.windows().length).toBe(2)
  floating = app!.windows().find((window) => window.url().includes('#workspace='))!
  await expect.poll(() => sizes(page)).toEqual(changed)
  await expect.poll(() => sizes(floating)).toEqual(['0', '304'])
  const restoredGroups = floating.getByRole('region', { name: 'Editor group', exact: true })
  await expect(restoredGroups).toHaveCount(2)
  await expect(restoredGroups.first()).toHaveClass(/ring-1/)
  const focusedName = (window: Page): Promise<string | undefined> =>
    window.evaluate(() => {
      const input = document.activeElement
      return input instanceof HTMLInputElement ? input.value : input?.textContent?.trim()
    })
  await expect.poll(() => focusedName(floating)).toBe('Floating item')
  // The new terminal must not take the focus from the restored sidebar row.
  await expect(page.locator('[data-terminal-id]')).toBeVisible()
  await expect(sidebarRow()).toBeFocused()
})

test('a missing focus target falls back to the active editor', async () => {
  await createWorkItem('Removed item')
  await openInboxMenu()
  await page.getByRole('button', { name: 'Expand E2E project', exact: true }).click()
  await page.getByRole('button', { name: /^Removed item Work item stage/ }).focus()
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const item = state.workItems.find(({ name }) => name === 'Removed item')!
    await window.api.projects.request({ action: 'deleteWorkItem', workItemId: item.id })
  })
  await app!.close()
  await launchApp()
  await expect(page.getByRole('tabpanel', { name: 'Inbox', exact: true })).toBeFocused()

  await page.getByRole('tab', { name: 'Inbox', exact: true }).click()
  await app!.close()
  await launchApp()
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toBeFocused()
})

test('workspace restores scroll after work item content becomes tall enough', async () => {
  await createWorkItem('Delayed scroll item')
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  await description.fill(Array.from({ length: 35 }, (_, index) => `Draft line ${index}`).join('\n'))
  await description.blur()
  const pane = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('region', { name: 'Work item details', exact: true }) })
  const paneId = await pane.getAttribute('id')
  await pane.evaluate((element) => {
    element.scrollTop = 180
  })
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBe(180)
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('workspace')
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        try {
          return await new Promise<boolean>((resolve, reject) => {
            const request = database.transaction('session').objectStore('session').get('current')
            request.onsuccess = () =>
              resolve(
                request.result?.tabs?.some(
                  (tab: { values: { scrollTop?: number } }) => tab.values.scrollTop === 180
                ) ?? false
              )
            request.onerror = () => reject(request.error)
          })
        } finally {
          database.close()
        }
      })
    )
    .toBe(true)
  await page.addInitScript(() => {
    const hideContent = (): void => {
      if (!document.head || document.getElementById('scroll-test-delay')) return
      const style = document.createElement('style')
      style.id = 'scroll-test-delay'
      style.textContent = '[role="tabpanel"] > * { display: none !important; }'
      document.head.append(style)
      observer.disconnect()
    }
    const observer = new MutationObserver(hideContent)
    observer.observe(document, { childList: true, subtree: true })
    hideContent()
  })
  await page.reload()
  const restoredPane = page.locator(`[id="${paneId}"]`)
  await expect(restoredPane.locator('[aria-label="Work item details"]')).toBeAttached()
  await expect.poll(() => restoredPane.evaluate((element) => element.scrollTop)).toBe(0)
  const saved = await page.evaluate(async (id) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise<number | undefined>((resolve, reject) => {
        const request = database.transaction('session').objectStore('session').get('current')
        request.onsuccess = () =>
          resolve(
            request.result?.tabs?.find((tab: { id: string }) => `panel-${tab.id}` === id)?.values
              ?.scrollTop
          )
        request.onerror = () => reject(request.error)
      })
    } finally {
      database.close()
    }
  }, paneId)
  expect(saved).toBe(180)
  await page.locator('#scroll-test-delay').evaluate((style) => style.remove())
  await expect.poll(() => restoredPane.evaluate((element) => element.scrollTop)).toBe(180)

  await page.reload()
  await expect(restoredPane.locator('[aria-label="Work item details"]')).toBeAttached()
  await restoredPane.hover()
  await page.mouse.wheel(0, -100)
  await page.locator('#scroll-test-delay').evaluate((style) => style.remove())
  await expect
    .poll(() => restoredPane.evaluate((element) => element.scrollHeight > element.clientHeight))
    .toBe(true)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  await expect.poll(() => restoredPane.evaluate((element) => element.scrollTop)).toBe(0)
})

test('conversation drafts and attachments survive restart and offer discard without sending on Save', async () => {
  await createProject()
  await page.evaluate(async (repositoryLocation) => {
    const reply = await window.api.projects.request({
      action: 'create',
      name: 'Preview project',
      description: '',
      color: 'var(--color-foreground)',
      repositoryLocation
    })
    if (!reply.ok) throw new Error(reply.error)
  }, process.cwd())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('Keep this draft')
  await page.locator('input[type=file]').setInputFiles({
    name: 'draft.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('retained attachment')
  })
  await expect(page.getByText('draft.txt', { exact: true })).toBeVisible()
  await app!.close()
  await launchApp()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toContainText(
    'Keep this draft'
  )
  await expect(page.getByText('draft.txt', { exact: true })).toBeVisible()
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(strip.getByRole('tab')).toHaveCount(2)
  await expect(strip.getByRole('tab', { name: /New conversation/ })).toHaveCSS(
    'font-style',
    'italic'
  )
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'Preview project', exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toContainText(
    'Keep this draft'
  )
  await page
    .getByRole('button', { name: 'Close New conversation · E2E project', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Shift+T')
  await expect(strip.getByRole('tab', { name: /New conversation/ })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await expect(page.getByText('draft.txt', { exact: true })).toHaveCount(0)
  await page.reload()
  await expect(strip.getByRole('tab', { name: /New conversation/ })).toBeVisible()
  const storedAttachments = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise<number>((resolve, reject) => {
        const request = database.transaction('attachments').objectStore('attachments').count()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    } finally {
      database.close()
    }
  })
  expect(storedAttachments).toBe(0)
})

test('restoration removes tabs for deleted entities and preserves the remaining selection', async () => {
  await createWorkItem('Deleted item')
  await page
    .getByRole('tablist', { name: 'Workspace tabs' })
    .getByRole('tab', { name: 'Deleted item', exact: true })
    .dblclick()
  await openInboxMenu()
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const item = state.workItems.find(({ name }) => name === 'Deleted item')!
    const reply = await window.api.projects.request({
      action: 'deleteWorkItem',
      workItemId: item.id
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await app!.close()
  await launchApp()
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(tabs.getByRole('tab')).toHaveText(['E2E project', 'Inbox'])
  await expect(tabs.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true')
})

test('main-view navigation promotes the source preview before opening or focusing its destination', async () => {
  await createWorkItem('Navigation source')
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(tabs.getByRole('tab')).toHaveText(['E2E project', 'Navigation source'])
  await expect(tabs.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCSS(
    'font-style',
    'normal'
  )
  await expect(tabs.getByRole('tab', { name: /Navigation source|Keep this draft/ })).toHaveCSS(
    'font-style',
    'italic'
  )
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Keep this draft')
  await page
    .getByRole('region', { name: 'Work item details', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await expect(tabs.getByRole('tab', { name: /Navigation source|Keep this draft/ })).toHaveCSS(
    'font-style',
    'normal'
  )
  await expect(tabs.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toHaveCount(0)
  await tabs.getByRole('tab', { name: /Navigation source|Keep this draft/ }).click()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Keep this draft'
  )
  await tabs.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await expect(tabs.getByRole('tab')).toHaveCount(3)
  await expect(tabs.getByRole('tab', { name: 'Edit E2E project', exact: true })).toHaveCSS(
    'font-style',
    'italic'
  )
})

test('locked groups route navigation elsewhere and layout presets retain empty destinations', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .press('Enter')
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Lock Group', exact: true }).click()
  await openInboxMenu()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).first().getByRole('tab')
  ).toHaveText(['E2E project'])
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).last().getByRole('tab')
  ).toHaveText(['Inbox'])
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).last().click()
  await page.getByRole('menuitem', { name: 'Grid (2 × 2)', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(4)
  await page.reload()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(4)
  await expect(page.locator('[aria-label="Locked group"]')).toHaveCount(1)
})

test('sidebar counts permissions, failures and unread messages, filters groups and shares read state across windows', async () => {
  const repository = join(userData, 'sidebar-repo')
  await mkdir(repository, { recursive: true })
  execFileSync('git', ['init', '--initial-branch=main', repository])
  execFileSync('git', ['config', 'user.name', 'E2E'], { cwd: repository })
  execFileSync('git', ['config', 'user.email', 'e2e@example.com'], { cwd: repository })
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Initial commit'], { cwd: repository })

  await createProject(repository)
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Quiet project')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(repository)
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  await openInboxMenu()
  await page.getByRole('tab', { name: 'Inbox', exact: true }).click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await opened
  await floating.waitForLoadState('domcontentloaded')
  await floating.getByRole('button', { name: 'Show left side bar (Ctrl+B)' }).click()

  const mainConversations = page.getByRole('region', { name: 'Conversations', exact: true })
  const floatingConversations = floating.getByRole('region', { name: 'Conversations', exact: true })
  await expect(
    floatingConversations.getByRole('button', { name: 'E2E project', exact: true })
  ).toBeVisible()

  const ids = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const projectId = state.projects.find(({ name }) => name === 'E2E project')!.id
    const send = async (prompt: string, permission?: 'alwaysAsk'): Promise<{ id: string }> => {
      const reply = await window.api.conversations.request({
        action: 'send',
        projectId,
        newConversationId: crypto.randomUUID(),
        prompt,
        ...(permission ? { permission } : {})
      })
      if (!reply.ok) throw new Error(reply.error)
      return { id: reply.conversation.id }
    }
    const unread = await send('Unread note')
    const failed = await send('FAIL_TURN')
    const permission = await send('PERMISSION_STREAM', 'alwaysAsk')
    return { unreadId: unread.id, failedId: failed.id, permissionId: permission.id }
  })

  await expect
    .poll(() =>
      page.evaluate(async ({ unreadId, failedId, permissionId }) => {
        const list = await window.api.conversations.request({ action: 'list' })
        if (!list.ok) return false
        const byId = new Map(list.conversations.map((item) => [item.id, item]))
        const unread = byId.get(unreadId)
        const failed = byId.get(failedId)
        const permission = byId.get(permissionId)
        return Boolean(
          unread?.status === 'completed' &&
          unread.latestMessageId &&
          failed?.status === 'failed' &&
          failed.latestMessageId &&
          permission?.pendingPermission &&
          permission.latestMessageId
        )
      }, ids)
    )
    .toBe(true)

  // Read the permission conversation so only its permission state counts, while FAIL_TURN counts as Failed and Unread.
  await mainConversations.getByRole('button', { name: /^E2E project/ }).click()
  await mainConversations.getByRole('button', { name: /^PERMISSION_STREAM/ }).click()
  await expect(page.getByRole('button', { name: 'Allow once', exact: true })).toBeVisible()
  await openInboxMenu()
  await mainConversations.getByRole('button', { name: /^E2E project/ }).click()

  for (const region of [mainConversations, floatingConversations]) {
    const projectRow = region.getByRole('button', { name: /^E2E project/ })
    await expect(projectRow).toHaveAttribute('aria-expanded', 'false')
    await expect(projectRow).toHaveAccessibleName(
      'E2E project 1 Waiting for permission 1 Failed 2 Unread'
    )
    await expect(region.getByRole('button', { name: 'Quiet project', exact: true })).toBeVisible()
  }

  // Answer the permission request and confirm the count clears in both windows without reload.
  await page.evaluate(async (conversationId) => {
    const reply = await window.api.conversations.request({ action: 'read', conversationId })
    if (!reply.ok || !reply.conversation) throw new Error('Missing conversation')
    const activity = reply.conversation.turns[0].activities.find(
      ({ type, status }) => type === 'permission' && status === 'pending'
    )
    if (!activity) throw new Error('Missing pending permission')
    await window.api.conversations.request({
      action: 'respondToPermission',
      conversationId,
      activityId: activity.id,
      decision: 'allowOnce'
    })
    await window.api.conversations.request({ action: 'stop', conversationId })
  }, ids.permissionId)

  for (const region of [mainConversations, floatingConversations]) {
    await expect(region.getByRole('button', { name: /^E2E project/ })).toHaveAccessibleName(
      'E2E project 1 Failed 2 Unread'
    )
  }

  // Expand in the floating window, check multi-state row (urgent state first, unread beside it), and read Unread note there.
  await floatingConversations.getByRole('button', { name: /^E2E project/ }).click()
  const failedRow = floatingConversations.getByRole('button', { name: /^FAIL_TURN/ })
  await expect(
    failedRow
      .getByRole('img')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))
  ).resolves.toEqual(['Failed', 'Unread'])
  await floatingConversations.getByRole('button', { name: /^Unread note/ }).click()

  // Main window sees Unread note as read without reload.
  await expect(
    mainConversations.getByRole('button', { name: /^E2E project/ })
  ).toHaveAccessibleName('E2E project 1 Failed 1 Unread')

  // Recent lists show the same order in both windows.
  await mainConversations.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await expect(
    floatingConversations.getByRole('button', { name: 'Recent conversations', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  const rowLabels = async (region: typeof mainConversations): Promise<string[]> =>
    region
      .locator('[data-sidebar-row]')
      .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ''))
  await expect
    .poll(async () => rowLabels(mainConversations))
    .toEqual(await rowLabels(floatingConversations))

  // Grouped filter hides unmatched projects, reveals matches inside collapsed groups, and restores expanded groups on Clear filter.
  await mainConversations
    .getByRole('button', { name: 'Grouped conversations', exact: true })
    .click()
  await mainConversations.getByRole('button', { name: 'Quiet project', exact: true }).click()
  await expect(
    mainConversations.getByRole('button', { name: 'Quiet project', exact: true })
  ).toHaveAttribute('aria-expanded', 'true')
  await expect(mainConversations.getByRole('button', { name: /^E2E project/ })).toHaveAttribute(
    'aria-expanded',
    'false'
  )

  await mainConversations.getByRole('button', { name: 'Filter conversations', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Unread', exact: true }).click()
  const activeFilterButton = mainConversations.getByRole('button', {
    name: 'Filter conversations: Unread',
    exact: true
  })
  await expect(activeFilterButton).toHaveAttribute('aria-pressed', 'true')
  await expect(mainConversations.getByRole('button', { name: 'Quiet project' })).toHaveCount(0)
  await expect(mainConversations.getByRole('button', { name: /^FAIL_TURN/ })).toBeVisible()
  await expect(mainConversations.getByRole('button', { name: /^Unread note/ })).toHaveCount(0)

  await activeFilterButton.click()
  await page.getByRole('menuitem', { name: 'Waiting for permission', exact: true }).click()
  await expect(
    mainConversations.getByText('No conversations match Waiting for permission.', { exact: true })
  ).toBeVisible()

  await mainConversations
    .getByRole('button', { name: 'Filter conversations: Waiting for permission', exact: true })
    .click()
  await page.getByRole('menuitem', { name: 'Clear filter', exact: true }).click()
  await expect(
    mainConversations.getByRole('button', { name: 'Filter conversations', exact: true })
  ).toHaveAttribute('aria-pressed', 'false')
  await expect(
    mainConversations.getByRole('button', { name: 'Quiet project', exact: true })
  ).toHaveAttribute('aria-expanded', 'true')
  await expect(mainConversations.getByRole('button', { name: /^E2E project/ })).toHaveAttribute(
    'aria-expanded',
    'false'
  )
})

test('command registry blocks held Ctrl+W repeats, dialog bleed-through and Polish AltGr keys', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createWorkItem('Registry item')
  await openInboxMenu()
  await topMenuAction('Go', 'Ideas')
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await topMenuAction('File', 'New Conversation')
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')
  await expect(tabs).toHaveCount(5)

  // Holding Ctrl+W closes only one tab; repeated keydown events do not close more.
  const closeMod = process.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true }
  await page.evaluate((modifier) => {
    for (const repeat of [false, true, true, true]) {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'w',
          code: 'KeyW',
          ...modifier,
          repeat,
          bubbles: true,
          cancelable: true
        })
      )
    }
  }, closeMod)
  await expect(tabs).toHaveCount(4)

  // Opening a dialog and pressing Ctrl+W leaves all tabs behind it intact.
  await page.keyboard.press('ControlOrMeta+,')
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+w')
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(tabs).toHaveCount(4)

  // Polish AltGr characters arrive in a prompt, a title, and a terminal without triggering commands.
  const assertAltGrPassthrough = async (): Promise<void> => {
    const prevented = await page.evaluate(() => {
      const target = document.activeElement ?? document.body
      const pairs: Array<[string, string]> = [
        ['ą', 'KeyA'],
        ['ę', 'KeyE'],
        ['ł', 'KeyL'],
        ['ś', 'KeyS']
      ]
      return pairs.map(([key, code]) => {
        const event = new KeyboardEvent('keydown', {
          key,
          code,
          ctrlKey: true,
          altKey: true,
          bubbles: true,
          cancelable: true
        })
        target.dispatchEvent(event)
        return event.defaultPrevented
      })
    })
    expect(prevented).toEqual([false, false, false, false])
  }

  // 1. Work Item title
  await tabs.filter({ hasText: 'Registry item' }).click()
  const title = page.getByRole('textbox', { name: 'Name', exact: true })
  await title.click()
  await assertAltGrPassthrough()
  await page.keyboard.insertText(' ąęłś')
  await expect(title).toHaveValue('Registry item ąęłś')

  // 2. Conversation prompt
  await topMenuAction('File', 'New Conversation')
  const prompt = page.getByRole('textbox', { name: 'Message', exact: true })
  await prompt.click()
  await assertAltGrPassthrough()
  await page.keyboard.insertText('ąęłś')
  await expect(prompt).toContainText('ąęłś')

  // 3. Terminal
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  await expect(
    panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  ).toBeEnabled()
  const terminalInput = panel.locator('.xterm:visible .xterm-helper-textarea')
  await terminalInput.focus()
  await assertAltGrPassthrough()
  await terminalInput.pressSequentially('ąęłś')
  await expect
    .poll(() => terminalInput.inputValue())
    .toEqual(expect.stringMatching(/^(?=.*ą)(?=.*ę)(?=.*ł)(?=.*ś)/))
  await expect(tabs).toHaveCount(5)
})
