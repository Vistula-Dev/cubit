import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { failImplementation, startPermissionConversation } from '../support/inboxEntries'

/** Show the Inbox with a failed implementation and an agent that waits for permission. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 900))
  await failImplementation('Add an example')
  await startPermissionConversation(2)
  await page.getByRole('button', { name: 'Inbox, 2 open', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Inbox', exact: true }).getByRole('listitem')
  ).toHaveCount(2)
}
