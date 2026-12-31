import { expect } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { page, userData } from '../support/app'
import { createRepository } from '../support/repository'
import { createProject, sendMessage } from '../support/steps'

/** A Review whose verdict a message changed, followed by an answer that the user stopped. */
export async function openDemo(): Promise<void> {
  // Planning starts only after the fake Codex has estimated the difficulty.
  await writeFile(join(userData, 'answer-estimates'), '')
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await page.getByRole('button', { name: 'New Work Item' }).click()
  const creation = page.getByRole('dialog')
  await creation.getByRole('textbox', { name: 'Name', exact: true }).fill('Demo the Review verdict')
  await creation.getByRole('switch', { name: 'Assistance mode' }).check()
  await creation.getByRole('button', { name: 'Create Work Item' }).click()
  await page.getByRole('main').getByText('Demo the Review verdict', { exact: true }).click()
  await page.getByRole('button', { name: 'Start planning', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start planning', exact: true })
    .getByRole('button', { name: 'Start planning', exact: true })
    .click()
  await page.getByRole('button', { name: 'Accept implementation plan', exact: true }).click()
  await page.getByRole('button', { name: 'Accept plan and implement', exact: true }).click()
  await page.getByRole('button', { name: 'Accept implementation', exact: true }).click()
  await page.getByRole('button', { name: 'Accept and review', exact: true }).click()
  const verdict = page.getByRole('status').filter({ hasText: /verdict|changes/i })
  await expect(verdict).toHaveText('Changes needed', { timeout: 30_000 })
  await sendMessage('No implementation changes remain')
  await expect(verdict).toHaveText('No changes needed')
  // The fake Codex answers this and keeps working until the Turn is stopped.
  await sendMessage('MENU_WAIT')
  await expect(page.getByText('Retained response', { exact: true })).toHaveCount(3)
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Re-run review', exact: true })).toBeVisible()
  await expect(verdict).toHaveText('No changes needed')
  await expect(page.getByText('Verdict updated after your message', { exact: true })).toBeVisible()
}
