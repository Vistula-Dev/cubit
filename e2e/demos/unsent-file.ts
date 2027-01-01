import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { restoreProjectConversation } from '../support/restoreProjectConversation'
import { createAndOpenProject, sendMessage } from '../support/steps'

/** Shows the warning for closing a message whose file needs a minute to be read. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1300, 800))
  await createAndOpenProject(await createRepository())
  await restoreProjectConversation(page)
  await sendMessage('Explain the sign-in')
  await expect(page.getByText('Retained response')).toBeVisible()
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Then find the error in this recording')
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob): void {
      FileReader.prototype.readAsDataURL = read
      setTimeout(() => {
        if (this.onload) read.call(this, blob)
      }, 60_000)
    }
  })
  await page.locator('input[type=file]').setInputFiles({
    name: 'recording.log',
    mimeType: 'text/plain',
    buffer: Buffer.from('Sign-in failed\n')
  })
  await page.getByRole('button', { name: 'Close Explain the sign-in', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Unsent message not stored yet', exact: true })
  ).toContainText('recording.log is still being read.')
}
