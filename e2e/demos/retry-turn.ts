import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { createAndOpenProject, sendMessage, topMenuAction } from '../support/steps'

export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 850))
  await createAndOpenProject(await createRepository())
  if (await page.getByRole('button', { name: 'Application menu', exact: true }).isVisible()) {
    await page.getByRole('button', { name: 'Application menu', exact: true }).click()
    await page.getByRole('menuitem', { name: 'File', exact: true }).hover()
    await page.getByRole('menuitem', { name: 'New Conversation', exact: true }).click()
  } else await topMenuAction('File', 'New Conversation')
  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: 'Allow all', exact: true }).click()
  await page.getByRole('button', { name: /Hide right side bar/ }).click()
  await sendMessage('Add a README and a changelog')
  await expect(page.getByText('2 files changed', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled()
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('What should we document next?')
}
