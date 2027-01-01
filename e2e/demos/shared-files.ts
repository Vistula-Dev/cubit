import { expect, type Page } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { restoreProjectConversation } from '../support/restoreProjectConversation'
import { createProject } from '../support/steps'

async function attach(window: Page, name: string): Promise<void> {
  await window
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(`Content of ${name}`) })
}

/** Show one Conversation in two windows, with a stored file and one whose reading was interrupted. */
export async function openDemo(): Promise<void> {
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Fix login')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Retained response')).toBeVisible()
  await page.getByRole('tab', { selected: true }).first().click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await opened
  await expect(floating.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await attach(floating, 'notes.txt')
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  // The window goes away before it has read the second file.
  await floating.evaluate(() => {
    FileReader.prototype.readAsDataURL = () => {}
  })
  await attach(floating, 'large.txt')
  await expect(page.getByText(/^Reading file/)).toBeVisible()
  await floating.reload()
  for (const window of [page, floating])
    await expect(
      window.getByText('large.txt was not read completely. Attach it again.', { exact: true })
    ).toBeVisible()
}
