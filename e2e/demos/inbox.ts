import { expect } from '@playwright/test'
import { page } from '../support/app'
import { createRepository } from '../support/repository'
import { createAndOpenProject, topMenuAction } from '../support/steps'

/** Three Conversations that each wait for permission to run a command. */
export async function openDemo(): Promise<void> {
  await createAndOpenProject(await createRepository())
  const tasks = ['Fix invoice rounding', 'Add refund webhooks', 'Speed up cold start']
  for (const task of tasks) {
    await topMenuAction('File', 'New Conversation')
    await page.getByRole('combobox', { name: 'Permission level' }).click()
    await page.getByRole('option', { name: 'Always ask', exact: true }).click()
    // The fake Codex asks to run a command when a message ends like this.
    await page
      .getByRole('textbox', { name: 'Message', exact: true })
      .fill(`${task} and run the tests`)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Allow once', exact: true })).toBeVisible()
  }
}
