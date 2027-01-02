import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { failImplementation, startPermissionConversation } from '../support/inboxEntries'

/** The steps need a wide window, and a tiling window manager ignores a requested size. */
async function setFullScreen(fullScreen: boolean): Promise<void> {
  await app!.evaluate(({ BrowserWindow }, value) => {
    const [window] = BrowserWindow.getAllWindows()
    window.setSize(1400, 900)
    window.setFullScreen(value)
  }, fullScreen)
}

/** Show the Inbox with a failed implementation and an agent that waits for permission. */
export async function openDemo(): Promise<void> {
  await setFullScreen(true)
  await failImplementation('Add an example')
  await startPermissionConversation(2)
  await page.getByRole('button', { name: 'Inbox, 2 open', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Inbox', exact: true }).getByRole('listitem')
  ).toHaveCount(2)
  await setFullScreen(false)
}
