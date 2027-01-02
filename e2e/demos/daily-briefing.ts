import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import {
  continueTomorrow,
  createWorkItem,
  openBriefingMenu,
  startPermissionConversation
} from '../support/steps'

/** Shows the briefing on the day after a Work Item was completed and two agents asked. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 900))
  await createWorkItem('Add search', await createRepository())
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const [{ id }] = state.workItems
    const reply = await window.api.projects.request({
      action: 'moveWorkItem',
      workItemId: id,
      lifecycleState: 'completed',
      itemOrder: { done: [id] }
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await startPermissionConversation(1)
  await startPermissionConversation(2)
  await expect(page.getByRole('button', { name: 'Inbox, 2 open', exact: true })).toBeVisible()
  await continueTomorrow()
  await openBriefingMenu()
  const yesterday = page.getByRole('region', { name: 'Yesterday', exact: true })
  await expect(yesterday.getByRole('button')).toContainText('Completed')
  await expect(
    page.getByRole('region', { name: 'Today', exact: true }).getByRole('button')
  ).toHaveCount(2)
}
