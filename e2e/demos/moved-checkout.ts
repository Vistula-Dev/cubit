import { expect } from '@playwright/test'
import { page } from '../support/app'
import { createRepository, git } from '../support/repository'
import { restoreProjectConversation } from '../support/restoreProjectConversation'
import { createAndOpenProject, sendMessage } from '../support/steps'

/** Sends a message after the checkout was switched from `main` to `spike/tray` in a terminal. */
export async function openDemo(): Promise<void> {
  const repository = await createRepository({ 'notes.txt': 'Notes' })
  git(repository, 'branch', 'spike/tray')
  await createAndOpenProject(repository)
  await restoreProjectConversation(page)
  await page.getByRole('combobox', { name: 'Permission level', exact: true }).click()
  await page.getByRole('option', { name: 'Allow safe', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Branch', exact: true })).toHaveValue('main')
  git(repository, 'switch', 'spike/tray')
  await sendMessage('Fix the tray icon')
  await expect(page.getByRole('dialog', { name: 'Checkout changed', exact: true })).toBeVisible()
  console.log(`\nRepository: ${repository}`)
}
