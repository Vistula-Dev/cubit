import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { openIdeas } from '../support/steps'

const questions = [
  'Which format should settings use?',
  'Which format should exports use?',
  'Which format should logs use?'
]

/** A typed answer whose question was then answered elsewhere, next to suggested answers. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Answer in place')
  await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Choose file formats')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()

  const sidebar = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  for (const text of questions) {
    await sidebar.getByRole('button', { name: 'Add question', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Add question', exact: true })
    await dialog.getByRole('textbox', { name: 'New question', exact: true }).fill(text)
    await dialog.getByRole('button', { name: 'Add question', exact: true }).click()
    await expect(dialog).toBeHidden()
  }

  const first = sidebar.locator('details').filter({ hasText: questions[0] })
  await first.locator('summary').click()
  await first.getByRole('button', { name: 'Answer', exact: true }).click()
  await first
    .getByRole('textbox', { name: 'Human answer', exact: true })
    .fill('YAML, so people can edit it by hand')

  // The fake Codex suggests "JSON" for every open question after this message.
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Use JSON for storage')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(first.getByRole('region', { name: 'Suggested answer', exact: true })).toBeVisible({
    timeout: 15_000
  })

  // This is the request that a second window sends when it answers the same question.
  await page.evaluate(async (text) => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const idea = state.ideas[0]
    const reply = await window.api.ideas.request({
      action: 'answer',
      ideaId: idea.id,
      questionId: idea.questions.find((question) => question.text === text)!.id,
      answer: 'TOML, to match the other tools',
      expectedAnswer: null
    })
    if (!reply.ok) throw new Error(reply.error)
  }, questions[0])
  await expect(first.getByRole('alert')).toContainText('TOML, to match the other tools')

  await sidebar.locator('details').filter({ hasText: questions[1] }).locator('summary').click()
}
