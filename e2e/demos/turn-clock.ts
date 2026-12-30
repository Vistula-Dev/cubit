import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { createAndOpenProject, topMenuAction } from '../support/steps'

export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject(await createRepository())
  await topMenuAction('File', 'New Conversation')
  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: 'Always ask', exact: true }).click()
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('PERMISSION_COMMAND_DELAYED')
  await composer.press('Enter')
  await expect(
    page.getByRole('main').getByText(/Waiting for you · Elapsed (?:[1-9]\d*) seconds?/)
  ).toBeVisible()
}
