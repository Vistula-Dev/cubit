import { expect } from '@playwright/test'
import { page } from '../support/app'
import { createRepository } from '../support/repository'
import { createWorkItem } from '../support/steps'

/** A planning Conversation whose first Turn ended with an error from Codex. */
export async function openDemo(): Promise<void> {
  // The fake Codex recognises this name.
  await createWorkItem('Planning fails', await createRepository())
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await page.getByRole('button', { name: 'Start planning', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Start planning', exact: true })
  await modal.getByRole('button', { name: 'Start planning', exact: true }).click()
  await expect(
    page.getByRole('main').getByRole('alert').filter({ hasText: 'stream disconnected' })
  ).toBeVisible({ timeout: 15_000 })
}
