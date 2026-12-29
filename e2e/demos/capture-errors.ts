import { rename } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { createProject } from '../support/steps'

/** Delivers the request to save an Idea but drops the reply of the first successful save. */
async function loseFirstSavedReply(): Promise<void> {
  await app!.evaluate(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as {
        _invokeHandlers: Map<string, (event: unknown, input: unknown) => Promise<unknown>>
      }
    )._invokeHandlers
    const original = handlers.get('ideas:request')!
    let lost = false
    ipcMain.removeHandler('ideas:request')
    ipcMain.handle('ideas:request', async (event, input: { action?: string }) => {
      const reply = await original(event, input)
      if (input?.action === 'create' && (reply as { ok: boolean }).ok && !lost) {
        lost = true
        throw new Error('Reply lost in transit')
      }
      return reply
    })
  })
}

/** New Idea refused because its Project folder moved. The next save also loses its reply. */
export async function openDemo(): Promise<void> {
  const repository = await createRepository()
  await createProject(repository)
  await loseFirstSavedReply()

  await page
    .getByRole('region', { name: 'Ideas', exact: true })
    .getByRole('button', { name: 'New Idea', exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: 'New Idea', exact: true })
  await dialog
    .getByRole('textbox', { name: 'What’s your idea?', exact: true })
    .fill('Handle a moved repository')
  await dialog.getByRole('combobox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()
  await rename(repository, `${repository}-moved`)
  await dialog.getByRole('button', { name: 'Save Idea', exact: true }).click()
  await expect(dialog.getByRole('group', { name: 'Project recovery', exact: true })).toBeVisible({
    timeout: 15_000
  })
}
