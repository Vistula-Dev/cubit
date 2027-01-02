import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { implementationPlanSections } from '../../src/shared/workItems/implementationPlan'
import { page, userData } from './app'
import { createRepository } from './repository'
import { createWorkItem, sendMessage } from './steps'

const plan = implementationPlanSections
  .map((heading) => `## ${heading}\n\n1. Add the example.`)
  .join('\n\n')

/** Only one Conversation at a time may write in a checkout, so each one gets its own Project. */
export async function startPermissionConversation(number: number): Promise<void> {
  const name = `E2E project ${number}`
  const repositoryLocation = await createRepository({}, `repository-${number}`)
  await page.evaluate(
    async (project) => {
      const created = await window.api.projects.request({
        action: 'create',
        description: '',
        color: 'var(--color-project-1)',
        ...project
      })
      if (!created.ok) throw new Error(created.error)
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      const reply = await window.api.conversations.request({
        action: 'send',
        projectId: state.projects.find(({ name }) => name === project.name)!.id,
        newConversationId: crypto.randomUUID(),
        prompt: 'PERMISSION_STREAM',
        permission: 'alwaysAsk'
      })
      if (!reply.ok) throw new Error(reply.error)
    },
    { name, repositoryLocation }
  )
}

/** Makes the fake Codex answer with a plan. The message box would reformat its headings. */
async function proposePlan(): Promise<void> {
  await page.evaluate(async (prompt) => {
    const list = await window.api.conversations.request({ action: 'list' })
    if (!list.ok) throw new Error(list.error)
    const sent = await window.api.conversations.request({
      action: 'send',
      conversationId: list.conversations.find(({ workItemId }) => workItemId)!.id,
      prompt
    })
    if (!sent.ok) throw new Error(sent.error)
  }, `PLAN_RESPONSE:${plan}`)
}

/** Plans and implements a new Work Item, and then lets a later Turn of its Run fail. */
export async function failImplementation(name: string): Promise<void> {
  await createWorkItem(name, await createRepository())
  // Planning starts only after a difficulty estimate, which the fake Codex gives only when asked.
  await writeFile(join(userData, 'answer-estimates'), '')
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await page.getByRole('button', { name: 'Start planning', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start planning', exact: true })
    .getByRole('button', { name: 'Start planning', exact: true })
    .click()
  // A message sent before the first answer ends would steer that Turn instead.
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await proposePlan()
  await page.getByRole('button', { name: 'Accept implementation plan', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeEnabled({ timeout: 20_000 })
  await sendMessage('FAIL_TURN')
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible({
    timeout: 15_000
  })
}
