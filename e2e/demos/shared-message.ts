import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { restoreProjectConversation } from '../support/restoreProjectConversation'
import { createProject } from '../support/steps'

/** Show one Conversation in two windows, where a failed message returned before newer text. */
export async function openDemo(): Promise<void> {
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('Fix login')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Retained response')).toBeVisible()
  await page.getByRole('tab', { selected: true }).first().click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await opened
  const floatingMessage = floating.getByRole('textbox', { name: 'Message', exact: true })
  await expect(floatingMessage).toBeVisible()
  // The fake Codex takes eight seconds to refuse this message.
  await message.pressSequentially('SLOW_START 8000 THEN_FAIL')
  await expect(floatingMessage).toHaveText('SLOW_START 8000 THEN_FAIL')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(floatingMessage).toHaveText('')
  await floatingMessage.pressSequentially('Typed while sending')
  for (const window of [page, floating])
    await expect(
      window.getByRole('textbox', { name: 'Message', exact: true }).locator('p')
    ).toHaveText(['SLOW_START 8000 THEN_FAIL', 'Typed while sending'], { timeout: 15_000 })
}
