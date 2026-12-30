import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { implementationPlanSections } from '../../src/shared/workItems/implementationPlan'
import { app, page, userData } from '../support/app'
import { createRepository } from '../support/repository'
import { createWorkItem } from '../support/steps'

const plan = implementationPlanSections
  .map((heading) => `## ${heading}\n\nConcrete ${heading} details.`)
  .join('\n\n')

/** An Implementation set to Always ask whose latest Turn failed, ready to be resumed. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await writeFile(join(userData, 'answer-estimates'), '')
  await createWorkItem('Access levels', await createRepository())

  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await page.getByRole('button', { name: 'Start planning', exact: true }).click()
  const planning = page.getByRole('dialog', { name: 'Start planning', exact: true })
  await planning.getByRole('button', { name: 'Start planning', exact: true }).click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible({
    timeout: 30_000
  })

  // The fake Codex answers with the text after this prefix, which proposes the plan.
  await page.evaluate(async (prompt) => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const list = await window.api.conversations.request({
      action: 'list',
      projectId: state.projects[0].id
    })
    if (!list.ok) throw new Error(list.error)
    const sent = await window.api.conversations.request({
      action: 'send',
      conversationId: list.conversations[0].id,
      prompt
    })
    if (!sent.ok) throw new Error(sent.error)
  }, `PLAN_RESPONSE:${plan}`)

  await page
    .getByRole('group', { name: 'Implementation plan actions', exact: true })
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeEnabled({ timeout: 30_000 })

  const permission = page.getByRole('combobox', { name: 'Permission level', exact: true })
  await permission.click()
  await page.getByRole('option', { name: 'Always ask', exact: true }).click()
  await expect(permission).toHaveValue('Always ask')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('FAIL_TURN')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeEnabled({
    timeout: 30_000
  })
}
