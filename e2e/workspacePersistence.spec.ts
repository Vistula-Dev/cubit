import { expect, type Locator, type Page } from '@playwright/test'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { app, launchApp, page, test } from './support/app'
import { createProject, createWorkItem } from './support/steps'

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
  await restored.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect.poll(() => app!.windows().length).toBe(1)
  await page.getByRole('main').getByText('Floating draft', { exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Floating draft'
  )
  await expect(page.getByText('· Unsaved changes', { exact: true })).toHaveCount(0)
})

function workItemPanes(window: Page): Locator {
  return window
    .getByRole('tabpanel')
    .filter({ has: window.getByRole('region', { name: 'Work item details', exact: true }) })
}

test('two groups share unsaved edits without moving either reader', async () => {
  await createWorkItem('Fix login')
  await page.getByRole('tab', { name: 'Fix login', exact: true }).dblclick()
  await page
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill(Array.from({ length: 60 }, (_, index) => `Step ${index}`).join('\n'))
  await page.keyboard.press('Control+Backslash')
  const panes = workItemPanes(page)
  await expect(panes).toHaveCount(2)
  const [left, right] = [panes.nth(0), panes.nth(1)]
  const nameIn = (pane: Locator): Locator =>
    pane.getByRole('textbox', { name: 'Name', exact: true })
  const descriptionIn = (pane: Locator): Locator =>
    pane.getByRole('textbox', { name: 'Description', exact: true })
  const unsavedIn = (pane: Locator): Locator => pane.getByText('· Unsaved changes', { exact: true })
  await expect(descriptionIn(right)).toContainText('Step 59')

  await nameIn(left).fill('Fix sign-in')
  await expect(nameIn(right)).toHaveValue('Fix sign-in')
  await expect(unsavedIn(left)).toBeVisible()
  await expect(unsavedIn(right)).toBeVisible()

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
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('Control+k')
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
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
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
  await page.getByRole('button', { name: 'Inbox', exact: true }).click()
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
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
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
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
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
