import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { app, launchApp, page, test } from './support/app'
import {
  importFakeClickUpTask,
  installFakeClickUp,
  readFakeClickUpUpdates
} from './support/fakeClickUp'
import {
  createAndOpenProject,
  createIdea,
  createProject,
  createWorkItem,
  openIdeaSpecification,
  openInboxMenu
} from './support/steps'

async function activateArrangeAction(name: string, groupIndex = 0): Promise<void> {
  await page.getByRole('button', { name: 'Arrange tabs' }).nth(groupIndex).press('Enter')
  const menu = page.getByRole('menu')
  // Mantine moves focus asynchronously after opening the menu.
  await expect.poll(() => menu.evaluate((node) => node.contains(document.activeElement))).toBe(true)
  const action = menu.getByRole('menuitem', { name, exact: true })
  await action.focus()
  await expect(action).toBeFocused()
  await page.keyboard.press('Enter')
}

for (const [side, panelName, minimumSize, shortcut, inwardKey, outwardKey] of [
  ['left', 'Main navigation', 224, 'Control+b', 'ArrowRight', 'ArrowLeft'],
  ['right', 'Supporting panel', 160, 'Control+Alt+b', 'ArrowLeft', 'ArrowRight'],
  ['bottom', 'Terminal panel', 120, 'Control+Backquote', 'ArrowUp', 'ArrowDown']
] as const) {
  test(`${side} panel snaps at half its minimum and reopens during the same drag`, async () => {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 750))
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1100)
    if (side === 'bottom') await createAndOpenProject()
    if (side === 'bottom')
      await page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)' }).click()
    const sidebar = page.getByRole(side === 'bottom' ? 'region' : 'complementary', {
      name: panelName
    })
    const handle = page.getByRole('separator', {
      name: side === 'bottom' ? 'Resize terminal panel' : `Resize ${side} side bar`
    })
    let panelBox = (await sidebar.boundingBox())!
    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const move = (size: number): Promise<void> =>
      side === 'bottom'
        ? page.mouse.move(x, panelBox.y + panelBox.height - size)
        : page.mouse.move(
            side === 'left' ? panelBox.x + size : panelBox.x + panelBox.width - size,
            y
          )
    const startDrag = async (): Promise<void> => {
      await handle.hover()
      await page.mouse.down()
    }
    await startDrag()
    await move(360)
    await page.mouse.up()
    await expect(handle).toHaveAttribute('aria-valuenow', '360')
    await startDrag()
    await move(minimumSize / 2 - 1)
    await expect(page.getByText('Release to hide')).toBeVisible()
    await move(minimumSize)
    await expect(page.getByText('Release to hide')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(handle).toHaveAttribute('aria-valuenow', '360')
    await startDrag()
    for (const size of [minimumSize, minimumSize - 1, minimumSize / 2]) {
      await move(size)
      await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    }
    await expect(sidebar).toHaveCSS('overflow-x', 'hidden')
    await move(minimumSize / 2 - 1)
    await expect(sidebar).toHaveCount(0)
    await expect(handle).toHaveAttribute('aria-valuenow', '0')
    await move(minimumSize / 2)
    await expect(sidebar).toBeVisible()
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    await move(minimumSize / 2 - 1)
    await page.mouse.up()
    await expect(sidebar).toHaveCount(0)
    await page.keyboard.press(shortcut)
    await expect(handle).toHaveAttribute('aria-valuenow', '360')
    if (side === 'right') {
      for (const width of [800, 1200]) {
        await app!.evaluate(
          ({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 750),
          width
        )
        await expect(handle).toHaveAttribute('aria-valuenow', width === 800 ? '240' : '360')
      }
    }
    panelBox = (await sidebar.boundingBox())!
    await handle.dblclick()
    await expect(handle).toHaveAttribute(
      'aria-valuenow',
      String(side === 'left' ? 224 : side === 'right' ? 288 : 192)
    )
    await page.keyboard.press(shortcut)
    await expect(sidebar).toHaveCount(0)
    const edgeBox = (await handle.boundingBox())!
    await page.mouse.move(edgeBox.x + edgeBox.width / 2, edgeBox.y + edgeBox.height / 2)
    await page.mouse.down()
    await move(minimumSize)
    await page.mouse.up()
    await expect(sidebar).toBeVisible()
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    await handle.focus()
    await page.keyboard.press(outwardKey)
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    await page.keyboard.press(shortcut)
    await expect(sidebar).toHaveCount(0)
    await handle.focus()
    await page.keyboard.press(inwardKey)
    await expect(sidebar).toBeVisible()
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
  })
}

test('a Project creates a Conversation and reopens its tab from the sidebar', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)

  const target = page.getByRole('combobox', { name: 'Model Target' })
  await target.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Retained route history')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(tabs.getByRole('tab')).toHaveCount(2)
  await expect(tabs.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCSS(
    'font-style',
    'normal'
  )

  await page.reload()
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Retained route history' }).click()
  await expect(page.getByRole('heading', { name: 'Retained route history' })).toBeVisible()
  await expect(page.locator('p').getByText('Retained route history', { exact: true })).toBeVisible()
  await expect(page.getByText('Retained response')).toBeVisible()
  const editor = page.getByRole('textbox', { name: 'Message', exact: true })
  await editor.fill('Draft retained while arranging tabs')
  const originalTab = tabs.getByRole('tab', { name: 'Retained route history', exact: true })
  const originalId = await originalTab.getAttribute('id')
  if (!originalId) throw new Error('Missing original tab')
  await page
    .locator('[data-sidebar-row]')
    .filter({ hasText: 'Retained route history' })
    .dragTo(originalTab, { targetPosition: { x: 5, y: 10 } })
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(1)
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveCount(
    3
  )
  await expect(editor).toBeEmpty()
  const copy = page.getByRole('tab', { name: 'Retained route history', exact: true }).first()
  const copiedPane = page.getByRole('tabpanel', { name: 'Retained route history', exact: true })
  const paneBox = await copiedPane.boundingBox()
  if (!paneBox) throw new Error('Missing conversation pane')
  await copy.dragTo(copiedPane, { targetPosition: { x: paneBox.width - 5, y: paneBox.height / 2 } })
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(page.getByText('Retained response')).toHaveCount(2)
  await expect(
    page
      .locator(`[id="panel-${originalId.slice(4)}"]`)
      .getByRole('textbox', { name: 'Message', exact: true })
  ).toContainText('Draft retained while arranging tabs')
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCount(
    2
  )
  await expect(page.getByText('Retained response')).toHaveCount(2)
  await page
    .getByRole('button', { name: 'Close Retained route history', exact: true })
    .last()
    .click()
  await expect(page.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCount(
    1
  )
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toContainText(
    'Draft retained while arranging tabs'
  )
  const remainingPane = page.getByRole('tabpanel', { name: 'Retained route history', exact: true })
  const remainingBox = await remainingPane.boundingBox()
  if (!remainingBox) throw new Error('Missing remaining conversation pane')
  await page.keyboard.down('Control')
  try {
    await page
      .getByRole('tab', { name: 'Retained route history', exact: true })
      .dragTo(remainingPane, {
        targetPosition: { x: remainingBox.width - 5, y: remainingBox.height / 2 }
      })
  } finally {
    await page.keyboard.up('Control')
  }
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCount(
    2
  )
  const secondPane = page
    .getByRole('tabpanel', { name: 'Retained route history', exact: true })
    .last()
  await expect(secondPane.getByRole('textbox', { name: 'Message', exact: true })).toBeEmpty()
  await secondPane
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Shared conversation update')
  await secondPane.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(
    page.locator('p').getByText('Shared conversation update', { exact: true })
  ).toHaveCount(2)
})

test('workspace tabs replace previews, deduplicate entities and support keyboard and middle-click closing', async () => {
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
  const projectsRegion = page.getByRole('region', { name: 'Projects', exact: true })
  const project = projectsRegion.getByRole('button', { name: 'E2E project', exact: true })
  const otherProject = projectsRegion.getByRole('button', { name: 'Preview project', exact: true })
  await expect(otherProject).toBeVisible()
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await project.click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCSS(
    'font-style',
    'italic'
  )
  await otherProject.click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await expect(strip.getByRole('tab', { name: 'Preview project', exact: true })).toBeVisible()
  await project.dblclick()
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).not.toHaveClass(
    /italic/
  )
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await openInboxMenu()
  await expect(strip.getByRole('tab')).toHaveCount(2)
  await project.focus()
  await project.press('ArrowUp')
  await expect(strip.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true')
  await project.press('Enter')
  await expect(strip.getByRole('tab')).toHaveCount(2)
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(strip.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await strip.getByRole('tab', { name: 'Inbox' }).click({ button: 'middle' })
  await expect(strip.getByRole('tab')).toHaveCount(1)
  const before = await projectsRegion.boundingBox()
  await page.keyboard.press('Control+F4')
  await expect(strip).not.toBeVisible()
  expect(await projectsRegion.boundingBox()).toEqual(before)
  await app!.close()
  await launchApp()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).not.toBeVisible()
})

test('work item tabs protect invalid unsaved edits with save, discard and cancel', async () => {
  await createWorkItem('Original item')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await name.fill('')
  await page.keyboard.press('Control+w')
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(name).toHaveValue('')
  await page.getByRole('button', { name: 'Close Original item', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('name is required')
  await expect(strip.getByRole('tab', { name: 'Original item', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await page.getByRole('button', { name: 'Expand E2E project', exact: true }).click()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: /Original item/ })
    .press('Enter')
  await expect(name).toHaveValue('Original item')
  await name.fill('Saved item')
  await name.blur()
  await expect(strip.getByRole('tab', { name: 'Saved item', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close Saved item', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

test('closing an edited work item names it, compares its description and discards the edits', async () => {
  await createWorkItem('Authentication')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  await description.fill('Sign in with a password')
  await name.focus()
  const saved = (): Promise<string[]> =>
    page.evaluate(async () => {
      const reply = await window.api.projects.request({ action: 'state' })
      if (!reply.ok) throw new Error(reply.error)
      return reply.workItems.map(({ name, description }) => `${name} ${description}`)
    })
  const original = ['Authentication <p>Sign in with a password</p>']
  await expect.poll(saved).toEqual(original)
  await description.fill('Sign in with a passkey')
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await page.keyboard.press('Control+w')
  await expect(dialog).toContainText('Discarding restores the last saved description.')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(description).toBeFocused()
  expect(await saved()).toEqual(original)
  await description.fill('Sign in with a password')
  // Autosave refuses an empty name, so both fields stay unsaved.
  await name.fill('')
  await description.fill('Sign in with a passkey')
  await page.keyboard.press('Control+w')
  for (const text of ['Authentication', 'Title', 'Description'])
    await expect(dialog.getByText(text, { exact: true })).toBeVisible()
  await expect(dialog).toContainText('Work Item · E2E project')
  await expect(dialog).toContainText('Discarding restores the last saved title and description.')
  await dialog.getByRole('button', { name: 'View changes', exact: true }).click()
  const changes = dialog.getByRole('region', { name: 'Description', exact: true })
  await expect(changes).toContainText('Sign in with a password')
  await expect(changes).toContainText('Sign in with a passkey')
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/unsaved-changes.png') })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(name).toHaveValue('')
  await expect(description).toHaveText('Sign in with a passkey')
  await page.keyboard.press('Control+w')
  await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Authentication', exact: true })).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Control+Shift+t')
  await expect(name).toHaveValue('Authentication')
  await expect(description).toHaveText('Sign in with a password')
  expect(await saved()).toEqual(original)
})

test('sidebar drops open tabs in an empty workspace and tab dragging reorders them', async () => {
  await createProject()
  const project = page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await project.dragTo(page.getByLabel('Workspace editors'), { targetPosition: { x: 100, y: 150 } })
  await expect(strip.getByRole('tab')).toHaveText(['E2E project'])
  await expect(strip.getByRole('tab')).not.toHaveClass(/italic/)
  await page.getByRole('button', { name: 'Inbox', exact: true }).dragTo(strip)
  await expect(strip.getByRole('tab')).toHaveText(['E2E project', 'Inbox'])
  const projectTab = strip.getByRole('tab', { name: 'E2E project', exact: true })
  const tabBox = await projectTab.locator('..').boundingBox()
  if (!tabBox) throw new Error('Missing project tab')
  const dragData = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.setData('application/x-cubit-tab', JSON.stringify({ tabId: 'preview' }))
    transfer.effectAllowed = 'copyMove'
    return transfer
  })
  await projectTab.dispatchEvent('dragover', {
    dataTransfer: dragData,
    clientX: tabBox.x + 2,
    clientY: tabBox.y + 10
  })
  const preview = strip.locator('[data-tab-drop-preview]')
  await expect(preview).toBeVisible()
  const previewBox = await preview.boundingBox()
  expect(previewBox?.width).toBeCloseTo(tabBox.width, 0)
  expect(previewBox?.height).toBeGreaterThan(30)
  expect(previewBox?.x).toBeCloseTo(tabBox.x, 0)
  await projectTab.dispatchEvent('dragover', {
    dataTransfer: dragData,
    clientX: tabBox.x + tabBox.width - 2,
    clientY: tabBox.y + 10
  })
  await expect
    .poll(async () => (await preview.boundingBox())?.x)
    .toBeCloseTo(tabBox.x + tabBox.width, 0)
  await page.evaluate(() => window.dispatchEvent(new Event('dragend')))
  await expect(preview).toHaveCount(0)
  await dragData.dispose()
  await strip
    .getByRole('tab', { name: 'Inbox' })
    .dragTo(strip.getByRole('tab', { name: 'E2E project', exact: true }), {
      targetPosition: { x: 2, y: 10 }
    })
  await expect(strip.getByRole('tab')).toHaveText(['Inbox', 'E2E project'])
  await app!.close()
  await launchApp()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'Inbox',
    'E2E project'
  ])
})

test('dragging creates equal nested splits, retains mounted drafts, resizes and restores groups', async () => {
  await createWorkItem('Split item')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Draft across splits')
  await name.evaluate((element) => {
    Object.assign(window, { retainedTabInput: element })
  })
  await page
    .getByRole('button', { name: 'Inbox', exact: true })
    .dragTo(page.getByRole('tablist', { name: 'Workspace tabs' }))
  const inboxPane = page.getByRole('tabpanel', { name: 'Inbox' })
  const inboxBox = await inboxPane.boundingBox()
  if (!inboxBox) throw new Error('Missing inbox pane')
  await page
    .getByRole('tab', { name: /Split item|Draft across splits/ })
    .dragTo(inboxPane, { targetPosition: { x: inboxBox.width - 8, y: inboxBox.height / 2 } })
  const groups = page.getByRole('region', { name: 'Editor group', exact: true })
  await expect(groups).toHaveCount(2)
  const first = await groups.nth(0).boundingBox()
  const second = await groups.nth(1).boundingBox()
  expect(first?.width).toBeCloseTo(second?.width ?? 0, 0)
  await expect(inboxPane).toBeVisible()
  await expect(name).toHaveValue('Draft across splits')
  expect(
    await name.evaluate(
      (element) => element === (window as Window & { retainedTabInput?: Element }).retainedTabInput
    )
  ).toBe(true)
  const workPane = page.getByRole('tabpanel', { name: /Split item|Draft across splits/ })
  const box = await workPane.boundingBox()
  if (!box) throw new Error('Missing work item pane')
  await page
    .getByRole('tab', { name: 'Inbox', exact: true })
    .dragTo(workPane, { targetPosition: { x: box.width / 2, y: box.height - 8 } })
  await expect(groups).toHaveCount(3)
  const handles = page.getByRole('separator', { name: 'Resize editor groups' })
  await expect(handles).toHaveCount(2)
  await handles.nth(0).press('ArrowRight')
  await expect(handles.nth(0)).toHaveAttribute('aria-valuenow', '55')
  await app!.close()
  await launchApp()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(3)
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Draft across splits'
  )
  await expect(
    page.getByRole('separator', { name: 'Resize editor groups' }).nth(0)
  ).toHaveAttribute('aria-valuenow', '55')
  await page
    .getByRole('tab', { name: 'Inbox', exact: true })
    .dragTo(page.getByRole('tablist', { name: 'Workspace tabs' }).nth(0))
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await page.getByRole('tab', { name: /Split item|Draft across splits/ }).click()
  await page.keyboard.press('Control+F4')
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(1)
})

test('arrange controls reorder, split and move tabs using the keyboard', async () => {
  await createProject()
  const project = page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
  await project.press('Enter')
  await openInboxMenu()
  await activateArrangeAction('Move tab left')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'Inbox',
    'E2E project'
  ])
  await activateArrangeAction('Split below')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveCount(2)
  await activateArrangeAction('Move to group 1', 1)
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(1)
})

test('tab context controls pin tabs, preserve them on bulk close, reopen, and protect dirty views', async () => {
  await createWorkItem('Menu item')
  const project = page.getByRole('tab', { name: 'E2E project', exact: true })
  await project.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Pin Tab', exact: true }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(project.locator('..').locator('[aria-label="Pinned tab"]')).toBeVisible()
  await openInboxMenu()
  await page.getByRole('tab', { name: 'Inbox', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close Others', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'E2E project',
    'Inbox'
  ])
  await page.keyboard.press('Control+Shift+t')
  await expect(page.getByRole('tab', { name: 'Menu item', exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('')
  await page.getByRole('tab', { name: 'Menu item', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close All', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveCount(
    3
  )
  await page.getByRole('tab', { name: 'Menu item', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close All', exact: true }).click()
  await page.getByRole('radio', { name: 'Discard', exact: true }).check()
  await page.getByRole('button', { name: 'Close tabs', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'E2E project'
  ])
})

/** Opens a clean Inbox and five edited tabs beside the pinned Project. */
async function openSixTabs(): Promise<void> {
  await createAndOpenProject()
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  const project = tabs.getByRole('tab', { name: 'E2E project', exact: true })
  await project.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Pin Tab', exact: true }).click()
  await installFakeClickUp(app!, { name: 'Imported task' })
  await importFakeClickUpTask(page, 'incoming1', { implementing: 'building' })
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    for (const name of ['Sign in', 'Sign out']) {
      const reply = await window.api.projects.request({
        action: 'createWorkItem',
        projectId: state.projects[0].id,
        name,
        description: '',
        assistanceMode: false,
        lifecycleState: 'draft'
      })
      if (!reply.ok) throw new Error(reply.error)
    }
  })
  await openInboxMenu()
  await tabs.getByRole('tab', { name: 'Inbox', exact: true }).dblclick()
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  for (const [item, edited] of [
    ['Imported task', 'Reworded task'],
    ['Sign in', 'Sign in'],
    ['Sign out', '']
  ]) {
    await project.click()
    await page.getByRole('main').getByText(item, { exact: true }).click()
    await tabs.getByRole('tab', { name: item, exact: true }).dblclick()
    await expect(name).toHaveValue(item)
    if (edited !== item) await name.fill(edited)
  }
  await project.click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await tabs.getByRole('tab', { name: 'Edit E2E project', exact: true }).dblclick()
  await name.fill('')
  await createIdea('Replace passwords', 'Passkeys')
  await tabs.getByRole('tab', { name: 'Passkeys', exact: true }).dblclick()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Compare the options')
  // Typing in another window leaves this edit unsaved, because no field here loses focus.
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const { id } = state.workItems.find(({ name }) => name === 'Sign in')!
    const reply = await window.api.liveDrafts.request({
      action: 'change',
      document: { kind: 'workItem', id },
      field: 'name',
      edit: { value: 'Sign in with a passkey', base: 'Sign in' },
      revision: 0
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await expect(tabs.getByRole('tab')).toHaveCount(7)
}

test('closing six tabs asks about each draft and uploads or sends nothing', async () => {
  test.setTimeout(90_000)
  await openSixTabs()
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  const draft = (name: string): Locator => dialog.getByRole('radiogroup', { name, exact: true })
  const choose = (name: string, choice: string): Promise<void> =>
    draft(name).getByRole('radio', { name: choice, exact: true }).check()
  const workItems = (): Promise<string[]> =>
    page.evaluate(async () => {
      const reply = await window.api.projects.request({ action: 'state' })
      if (!reply.ok) throw new Error(reply.error)
      return reply.workItems.map(({ name }) => name).sort()
    })
  const closeAll = async (): Promise<void> => {
    await tabs.getByRole('tab', { name: 'Inbox', exact: true }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Close All', exact: true }).click()
    await expect(dialog).toBeVisible()
  }
  const submit = dialog.getByRole('button', { name: 'Close tabs', exact: true })

  await closeAll()
  await expect(dialog).toContainText('6 tabs closing. 5 drafts need a decision.')
  await expect(dialog).not.toContainText('Inbox')
  await expect(submit).toBeDisabled()
  await expect(draft('Sign out').getByRole('radio', { name: 'Save', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Save all locally', exact: true }).click()
  await expect(dialog.getByRole('status')).toHaveText(
    '1 to save · 4 to keep as drafts · 0 to discard · 0 to upload'
  )
  await expect(
    draft('Imported task').getByRole('radio', { name: 'Upload to ClickUp', exact: true })
  ).not.toBeChecked()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/close-drafts.png') })
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(tabs.getByRole('tab')).toHaveCount(7)
  expect(await workItems()).toEqual(['Imported task', 'Sign in', 'Sign out'])

  await closeAll()
  await choose('Sign in', 'Save')
  await choose('Sign out', 'Discard')
  await choose('Imported task', 'Keep draft')
  await choose('E2E project', 'Keep draft')
  await choose('Passkeys', 'Keep open')
  await expect(dialog.getByRole('status')).toHaveText(
    '1 to save · 2 to keep as drafts · 1 to discard · 0 to upload · 1 to keep open'
  )
  await submit.click()
  await expect(dialog).toHaveCount(0)
  await expect(tabs.getByRole('tab')).toHaveText(['E2E project', 'Passkeys'])
  expect(await workItems()).toEqual(['Imported task', 'Sign in with a passkey', 'Sign out'])

  // The shortcut asks the same question, and the keyboard alone can answer it.
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(message).toHaveText('Compare the options')
  await message.focus()
  await page.keyboard.press('Control+Shift+K')
  await page.keyboard.press('w')
  await expect(dialog).toContainText('1 tab closing. 1 draft needs a decision.')
  await draft('Passkeys').getByRole('radio', { name: 'Keep draft', exact: true }).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Enter')
  await expect(tabs.getByRole('tab')).toHaveText(['E2E project'])
  expect(await readFakeClickUpUpdates(app!)).toEqual([])

  await app!.close()
  await launchApp()
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  const project = page.getByRole('tab', { name: 'E2E project', exact: true })
  await project.click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await expect(name).toHaveValue('')
  await page
    .getByRole('region', { name: 'Ideas', exact: true })
    .getByRole('button', { name: /Passkeys/ })
    .click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveText(
    'Compare the options'
  )
  await expect(page.getByRole('region', { name: 'Conversation messages' })).not.toContainText(
    'Compare the options'
  )
  await project.click()
  await page.getByRole('main').getByText('Imported task', { exact: true }).click()
  await expect(name).toHaveValue('Reworded task')
  await project.click()
  await page.getByRole('main').getByText('Sign out', { exact: true }).click()
  await expect(name).toHaveValue('Sign out')
})

test('Idea sidebar follows the focused inner editor and survives joining', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Keep each editor context', 'Split discovery')
  await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const reply = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId: state.ideas[0].id,
      baseRevisionId: null,
      content: {
        problem: 'Inspect both editors',
        intendedBehavior: 'Read a specification in either view',
        constraints: '',
        nonGoals: '',
        decisionIds: [],
        sources: [],
        requirements: [
          {
            id: crypto.randomUUID(),
            number: 1,
            text: 'Keep each editor independent',
            acceptanceCriteria: [
              {
                id: crypto.randomUUID(),
                number: 1,
                text: 'Each view opens its own document',
                sources: []
              }
            ],
            sources: [],
            decisionIds: [],
            questionIds: []
          }
        ]
      }
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  const tab = page.getByRole('tab', { name: 'Split discovery', exact: true })
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split Editor in Group', exact: true }).click()
  const panes = page
    .getByLabel('Workspace editors', { exact: true })
    .locator('[role="tabpanel"]:visible')
  await expect(panes).toHaveCount(2)
  const primary = panes.first()
  const inner = panes.last()
  await inner.getByRole('heading', { name: 'Split discovery', exact: true }).click()
  await openIdeaSpecification()
  await expect(inner.getByRole('button', { name: 'Back to discussion', exact: true })).toBeVisible()
  await expect(
    primary.getByRole('button', { name: 'Back to discussion', exact: true })
  ).toHaveCount(0)
  await primary.getByRole('heading', { name: 'Split discovery', exact: true }).click()
  await openIdeaSpecification()
  await expect(
    primary.getByRole('button', { name: 'Back to discussion', exact: true })
  ).toBeVisible()
  await inner.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await expect(panes).toHaveCount(1)
  await primary.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await openIdeaSpecification()
  await expect(
    primary.getByRole('button', { name: 'Back to discussion', exact: true })
  ).toBeVisible()
})

test('split commands copy sole tabs, layouts preserve mounted drafts, and inner splits guard joining', async () => {
  await createWorkItem('Inner item')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Primary draft')
  const item = page.getByRole('tab', { name: /Inner item|Primary draft/ })
  await item.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split Editor in Group', exact: true }).click()
  const names = page.getByRole('textbox', { name: 'Name', exact: true })
  await expect(names).toHaveCount(2)
  await names.last().fill('')
  await expect(names.first()).toHaveValue('')
  await item.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.reload()
  await expect(names.first()).toHaveValue('')
  await expect(names.last()).toHaveValue('')
  await item.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split Right', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: /Inner item|Primary draft/ })).toHaveCount(2)
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).last().click()
  await page.getByRole('menuitem', { name: 'Maximize Group', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(1)
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Restore Group Sizes', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(names.first()).toHaveValue('')
  await page
    .getByRole('tab', { name: /Inner item|Primary draft/ })
    .first()
    .click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await expect(names.first()).toHaveValue('Primary draft')
  await expect(names).toHaveCount(2)
})

test('multi-selection drags tabs together, group handles move whole groups, and hovering activates a tab', async () => {
  await createWorkItem('Multi item')
  await openInboxMenu()
  const project = page.getByRole('tab', { name: 'E2E project', exact: true })
  await project.click()
  await page.getByRole('tab', { name: 'Multi item', exact: true }).click({ modifiers: ['Shift'] })
  const pane = page.getByRole('tabpanel', { name: 'Multi item', exact: true })
  const box = await pane.boundingBox()
  if (!box) throw new Error('Missing work item pane')
  await project.dragTo(pane, { targetPosition: { x: box.width - 5, y: box.height / 2 } })
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).last().getByRole('tab')
  ).toHaveText(['E2E project', 'Multi item'])
  await page
    .getByRole('button', { name: 'Drag editor group' })
    .last()
    .dragTo(page.getByRole('tablist', { name: 'Workspace tabs' }).first())
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(1)
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.setData('application/x-cubit-tab', JSON.stringify({ tabId: 'hover' }))
    return transfer
  })
  await page
    .getByRole('tab', { name: 'Inbox', exact: true })
    .dispatchEvent('dragover', { dataTransfer: data })
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.evaluate(() => window.dispatchEvent(new Event('dragend')))
  await data.dispose()
})
