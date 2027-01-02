import { join } from 'node:path'
import { expect } from '@playwright/test'
import { app, page, test } from './support/app'
import { failImplementation, startPermissionConversation } from './support/inboxEntries'
import { createAndOpenProject, createWorkItem, openInboxMenu } from './support/steps'

const inboxShortcutKey = process.platform === 'darwin' ? 'Meta+Shift+Y' : 'Control+Shift+Y'
const inboxShortcutLabel = process.platform === 'darwin' ? '⇧⌘Y' : 'Ctrl+Shift+Y'

test('bell opens empty popover with shortcut tooltip, opens full Inbox via shortcut or menu, and keeps Account accessible', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  const bell = page.getByRole('button', { name: 'Inbox', exact: true })
  await expect(bell).toBeVisible()
  await expect(bell).toHaveText('')

  await bell.hover()
  await expect(page.getByRole('tooltip')).toHaveText(`Inbox (${inboxShortcutLabel})`)
  await page.mouse.move(0, 0)

  await bell.click()
  const popover = page.getByRole('dialog', { name: 'Inbox', exact: true })
  await expect(popover).toBeVisible()
  await expect(popover.getByText('Nothing needs you right now', { exact: true })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await page.mouse.move(0, 0)

  await bell.focus()
  await bell.press('Enter')
  await expect(popover).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(bell).toBeFocused()

  await bell.press('Space')
  await expect(popover).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(bell).toBeFocused()

  await page.keyboard.press('Tab')
  const account = page.getByRole('button', { name: 'Account — coming soon', exact: true })
  await expect(account).toBeFocused()
  await expect(account).toBeDisabled()
  await expect(account).toHaveAttribute('aria-disabled', 'true')
  await expect(
    page.getByRole('tooltip', { name: 'Account — coming soon', exact: true })
  ).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Space')
  await account.click({ force: true })
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Go', exact: true }).click()
  const goInbox = page.getByRole('menuitem', { name: 'Inbox', exact: true })
  await expect(goInbox).toContainText(inboxShortcutLabel)
  await goInbox.click()
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toBeVisible()

  await page.keyboard.press('Control+w')
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveCount(0)

  await page.keyboard.press(inboxShortcutKey)
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toBeVisible()

  await page.keyboard.press('Control+w')
  await bell.click()
  await expect(popover).toBeVisible()
  await page.keyboard.press(inboxShortcutKey)
  await expect(popover).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toBeVisible()
})

test('bell popover returns focus to a Work Item field on Escape, outside click and bell toggle', async () => {
  await createWorkItem('Focus target')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Typing draft')
  await expect(name).toBeFocused()

  const bell = page.getByRole('button', { name: 'Inbox', exact: true })
  const popover = page.getByRole('dialog', { name: 'Inbox', exact: true })
  const activeTab = page.getByRole('tab', { name: /Focus target|Typing draft/ })

  await bell.click()
  await expect(popover).toBeVisible()
  await expect(activeTab).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(activeTab).toHaveAttribute('aria-selected', 'true')
  await expect(name).toBeFocused()
  await page.keyboard.type(' kept')
  await expect(name).toHaveValue('Typing draft kept')

  await bell.click()
  await expect(popover).toBeVisible()
  await page.locator('img[alt="Cubit"]').click()
  await expect(popover).toHaveCount(0)
  await expect(name).toBeFocused()

  await bell.click()
  await expect(popover).toBeVisible()
  await bell.click()
  await expect(popover).toHaveCount(0)
  await expect(name).toBeFocused()
})

test('dragging the bell opens Inbox in the tab strip and in a split editor group', async () => {
  await createAndOpenProject()
  const bell = page.getByRole('button', { name: 'Inbox', exact: true })
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })

  await bell.dragTo(strip)
  await expect(strip.getByRole('tab')).toHaveText(['E2E project', 'Inbox'])

  await page.getByRole('button', { name: 'Close Inbox', exact: true }).click()
  await expect(strip.getByRole('tab')).toHaveText(['E2E project'])

  const projectPane = page.getByRole('tabpanel', { name: 'E2E project', exact: true })
  const box = (await projectPane.boundingBox())!
  await bell.dragTo(projectPane, {
    targetPosition: { x: box.width - 8, y: box.height / 2 }
  })
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).last().getByRole('tab')
  ).toHaveText(['Inbox'])
})

test('badge counts live permission requests, ignores unread messages, updates every window and opens entries', async () => {
  test.setTimeout(60_000)
  await createAndOpenProject()
  const projectId = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return state.projects[0].id
  })

  // Seed four unread Conversations; they must not add to the Inbox badge.
  for (let index = 0; index < 4; index++) {
    await page.evaluate(
      async ({ id, number }) => {
        const reply = await window.api.conversations.request({
          action: 'send',
          projectId: id,
          newConversationId: crypto.randomUUID(),
          prompt: `Unread message ${number}`
        })
        if (!reply.ok) throw new Error(reply.error)
      },
      { id: projectId, number: index + 1 }
    )
  }
  await expect(page.getByRole('button', { name: 'Inbox', exact: true })).toHaveText('')

  // Open a floating window so cross-window count updates can be verified.
  const openedWindow = app!.waitForEvent('window')
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await openedWindow
  await floating.waitForLoadState('domcontentloaded')
  await floating.getByRole('button', { name: 'Show left side bar (Ctrl+B)' }).click()

  await startPermissionConversation(1)
  await startPermissionConversation(2)

  const bellTwo = page.getByRole('button', { name: 'Inbox, 2 open', exact: true })
  const floatingBellTwo = floating.getByRole('button', { name: 'Inbox, 2 open', exact: true })
  await expect(bellTwo).toHaveText('2', { timeout: 15_000 })
  await expect(floatingBellTwo).toHaveText('2', { timeout: 15_000 })

  // Opening, reading and closing the popover leaves the count at 2.
  await bellTwo.click()
  const popover = page.getByRole('dialog', { name: 'Inbox', exact: true })
  await expect(popover).toBeVisible()
  await expect(popover.getByText('2 open', { exact: true })).toBeVisible()
  const rows = popover
    .getByRole('list', { name: 'Inbox entries', exact: true })
    .getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('E2E project')
  await expect(rows.first()).toContainText('just now')
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(bellTwo).toHaveText('2')

  // Clicking a row opens the Conversation at its permission request; answering reduces count in every window.
  await bellTwo.click()
  await rows.first().getByRole('button').click()
  await expect(popover).toHaveCount(0)
  const allowOnce = page.getByRole('button', { name: 'Allow once', exact: true })
  await expect(allowOnce).toBeVisible({ timeout: 15_000 })
  await allowOnce.click()

  await expect(page.getByRole('button', { name: 'Inbox, 1 open', exact: true })).toHaveText('1', {
    timeout: 15_000
  })
  await expect(floating.getByRole('button', { name: 'Inbox, 1 open', exact: true })).toHaveText(
    '1',
    { timeout: 15_000 }
  )

  // Open Inbox from the popover opens the full Inbox tab.
  await page.getByRole('button', { name: 'Inbox, 1 open', exact: true }).click()
  await popover.getByRole('button', { name: 'Open Inbox', exact: true }).click()
  await expect(popover).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toBeVisible()

  // More than five entries shows five rows and how many are left out.
  for (let number = 3; number <= 7; number++) await startPermissionConversation(number)
  const bellSix = page.getByRole('button', { name: 'Inbox, 6 open', exact: true })
  await expect(bellSix).toHaveText('6', { timeout: 15_000 })
  await bellSix.click()
  await expect(popover.getByText('6 open', { exact: true })).toBeVisible()
  await expect(
    popover.getByRole('list', { name: 'Inbox entries', exact: true }).getByRole('listitem')
  ).toHaveCount(5)
  await expect(popover.getByText('1 more in Inbox', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')

  // Opening Inbox via menu also keeps working with open entries.
  await openInboxMenu()
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toBeVisible()
})

test('a failed Run stays listed until its retry completes, and opens at its retry action', async () => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1400, height: 900 })
  await failImplementation('Add an example')
  await startPermissionConversation(2)
  const popover = page.getByRole('dialog', { name: 'Inbox', exact: true })
  const rows = popover.getByRole('listitem')
  const failure = rows.filter({ hasText: 'Implementation failed' })
  const bell = page.getByRole('button', { name: 'Inbox, 2 open', exact: true })
  await expect(bell).toBeVisible({ timeout: 15_000 })
  await page.getByRole('tab', { name: 'Add an example', exact: true }).first().click()

  await bell.click()
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Asked by Codex' })).toHaveCount(1)
  await expect(failure).toContainText('Add an example')
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/inbox.png') })
  await failure.getByRole('button').click()
  await expect(
    page.getByRole('tab', { name: 'Add an example - Implementation', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  const resume = page.getByRole('button', { name: 'Resume', exact: true })
  await expect(resume).toBeInViewport()
  await expect(page.getByRole('region', { name: 'Resume summary', exact: true })).toBeFocused()

  // The retry waits for permission, so that the Inbox can be read while it works.
  await page.evaluate(async () => {
    const list = await window.api.conversations.request({ action: 'list' })
    if (!list.ok) throw new Error(list.error)
    const retried = await window.api.conversations.request({
      action: 'retryImplementation',
      conversationId: list.conversations.find(({ purpose }) => purpose === 'implementation')!.id,
      permission: 'alwaysAsk'
    })
    if (!retried.ok) throw new Error(retried.error)
  })
  await page.getByRole('button', { name: 'Inbox, 3 open', exact: true }).click()
  await expect(failure).toContainText('Retry is running')
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/inbox-retry.png') })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Allow once', exact: true }).click()
  await bell.waitFor({ state: 'detached' })
  await expect(page.getByRole('button', { name: 'Inbox, 1 open', exact: true })).toBeVisible()
})
