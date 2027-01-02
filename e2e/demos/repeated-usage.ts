import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import { createAndOpenProject, sendMessage, topMenuAction } from '../support/steps'

/** Show a full usage reading that is newer than the last value Codex sent during a Turn. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject(await createRepository())
  await topMenuAction('File', 'New Conversation')
  await sendMessage('LIVE_USAGE 30')
  await page.getByRole('button', { name: 'Usage', exact: true }).click()
  const remaining = page.getByRole('progressbar', { name: '5h limit remaining allowance' })
  await expect(remaining).toHaveAttribute('aria-valuenow', '70')
  // A full reading is reused for 15 seconds, counted from the check at startup.
  await page.waitForTimeout(16_000)
  await page.getByRole('button', { name: 'Refresh usage', exact: true }).click()
  await expect(remaining).toHaveAttribute('aria-valuenow', '86')
  await page.keyboard.press('Escape')
}
