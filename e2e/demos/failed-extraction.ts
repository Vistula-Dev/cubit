import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createIdea, sendMessage } from '../support/steps'

/** An interrupted extraction of an Idea that already has 20 suggestions to review. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  // The title selects the behavior of the fake Codex.
  await createIdea('Retain suggestions across errors', 'Keep suggestions')
  await sendMessage('Initial 20 suggestions')
  const panel = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await panel.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await expect(panel.getByRole('group', { name: 'Suggestion 20', exact: true })).toBeVisible()

  const answers = page
    .getByRole('region', { name: 'Conversation messages' })
    .getByText('Retained response', { exact: true })
  const followUps = ['Follow-up 1', 'Follow-up 2', 'Follow-up 3', 'INTERRUPT_EXTRACT']
  for (const [index, message] of followUps.entries()) {
    await sendMessage(message)
    await expect(answers).toHaveCount(index + 2)
  }
  await panel.getByRole('button', { name: 'Cancel extraction', exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  await expect(panel.getByRole('status', { name: 'Suggestion status', exact: true })).toContainText(
    '8 messages not analyzed'
  )
}
