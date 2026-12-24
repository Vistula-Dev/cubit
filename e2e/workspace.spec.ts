import { expect } from '@playwright/test'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { app, launchApp, page, test } from './support/app'
import {
  createAndOpenProject,
  createProject,
  createWorkItem,
  openIdeaSpecification,
  openIdeas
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
    if (side === 'bottom') await createAndOpenProject()
    if (side === 'bottom')
      await page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)' }).click()
    const sidebar = page.getByRole(side === 'bottom' ? 'region' : 'complementary', {
      name: panelName
    })
    const handle = page.getByRole('separator', {
      name: side === 'bottom' ? 'Resize terminal panel' : `Resize ${side} side bar`
    })
    const panelBox = (await sidebar.boundingBox())!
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
    await page.mouse.move(x, y)
    await page.mouse.down()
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
  const project = page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await project.click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCSS(
    'font-style',
    'italic'
  )
  await page.getByRole('button', { name: 'Inbox', exact: true }).click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await expect(strip.getByRole('tab', { name: 'Inbox' })).toBeVisible()
  await project.dblclick()
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).not.toHaveClass(
    /italic/
  )
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Space')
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
  const before = await page.getByRole('region', { name: 'Projects', exact: true }).boundingBox()
  await page.keyboard.press('Control+F4')
  await expect(strip).not.toBeVisible()
  expect(await page.getByRole('region', { name: 'Projects', exact: true }).boundingBox()).toEqual(
    before
  )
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
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click()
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
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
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
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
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
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'E2E project'
  ])
})

test('Idea sidebar follows the focused inner editor and survives joining', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Split discovery')
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('Keep each editor context')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
            text: 'Keep each editor independent',
            acceptanceCriteria: ['Each view opens its own document'],
            sources: []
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
  await item.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.reload()
  await expect(names.first()).toHaveValue('Primary draft')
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
  await expect(names.first()).toHaveValue('Primary draft')
  await page
    .getByRole('tab', { name: /Inner item|Primary draft/ })
    .first()
    .click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(names.first()).toHaveValue('Primary draft')
  await expect(names).toHaveCount(2)
})

test('multi-selection drags tabs together, group handles move whole groups, and hovering activates a tab', async () => {
  await createWorkItem('Multi item')
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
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
  const sessionId = new URL(restored.url()).hash.slice('#workspace='.length)
  await restored.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect.poll(() => app!.windows().length).toBe(1)
  const savedName = await page.evaluate(async (id) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const request = database.transaction('session').objectStore('session').get(id)
        request.onsuccess = () =>
          resolve(
            request.result.tabs.find((tab) => tab.content.kind === 'workItem')?.values[
              'work-item-name'
            ]
          )
        request.onerror = () => reject(request.error)
      })
    } finally {
      database.close()
    }
  }, sessionId)
  expect(savedName).toBe('Floating draft')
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
