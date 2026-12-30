import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { createAndOpenProject } from '../support/steps'

/** Show a failed conversation search alongside matching local records. */
export async function openDemo(): Promise<void> {
  await createAndOpenProject(await createRepository())
  await app!.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('conversations:request')
    ipcMain.handle('conversations:request', () => ({
      ok: false,
      error: 'Conversation search failed.'
    }))
  })
  await page.getByRole('textbox', { name: 'Search', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await dialog.getByRole('textbox').fill('project')
  await expect(dialog.getByRole('alert')).toContainText('Conversation search failed.')
}
