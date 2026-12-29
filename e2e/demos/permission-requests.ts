import { expect } from '@playwright/test'
import { page } from '../support/app'
import { createRepository } from '../support/repository'
import { restoreProjectConversation } from '../support/restoreProjectConversation'
import { createProject } from '../support/steps'

/** A Conversation on Always ask whose Turn waits for permission to run a command. */
export async function openDemo(): Promise<void> {
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: 'Always ask', exact: true }).click()
  // The fake Codex recognises this message.
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('PERMISSION_COMMAND')
  await composer.press('Enter')
  await expect(
    page
      .getByRole('region', { name: 'Conversation messages' })
      .locator('details[open]', { hasText: 'Run command' })
  ).toBeVisible({ timeout: 15_000 })
}
