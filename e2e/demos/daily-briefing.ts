import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import {
  continueTomorrow,
  createAndOpenProject,
  openBriefingMenu,
  startPermissionConversation
} from '../support/steps'

/** Shows the briefing on the day after a Work Item was completed and two agents asked. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 900))
  await createAndOpenProject(await createRepository())
  await page.getByRole('button', { name: 'New Work Item', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New Work Item', exact: true })
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Add search')
  await dialog.getByRole('button', { name: 'Starting status', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Completed', exact: true }).click()
  await dialog.getByRole('button', { name: 'Create Work Item', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await startPermissionConversation(1)
  await startPermissionConversation(2)
  await expect(page.getByRole('button', { name: 'Inbox, 2 open', exact: true })).toBeVisible()
  await continueTomorrow()
  await openBriefingMenu()
  const yesterday = page.getByRole('region', { name: 'Yesterday', exact: true })
  await expect(yesterday.getByRole('button')).toContainText('Completed')
  await expect(
    page.getByRole('region', { name: 'Today', exact: true }).getByRole('button')
  ).toHaveCount(2)
}
