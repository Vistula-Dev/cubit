import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { openSixTabs } from '../support/openSixTabs'
import { createRepository } from '../support/repository'

/** Close All with five different drafts, one of them for ClickUp and two that are incomplete. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openSixTabs(await createRepository())
  await page.getByRole('tab', { name: 'Inbox', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close All', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes', exact: true })).toContainText(
    '6 tabs closing. 5 drafts need a decision.'
  )
}
