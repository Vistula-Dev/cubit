import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { importFakeClickUpTask, installFakeClickUp } from '../support/fakeClickUp'
import { createRepository } from '../support/repository'
import { createAndOpenProject } from '../support/steps'

/** A mapped update that waits, because the Project was not asked yet when to send it. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createAndOpenProject(await createRepository())
  await installFakeClickUp(app!, { name: 'Detect first launch of the day' })
  await importFakeClickUpTask(page, 'incoming1', { implementing: 'building', review: 'done' })
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const [{ id, name, description }] = state.workItems
    // An assisted Work Item moves only through its stages.
    await window.api.projects.request({
      action: 'editWorkItem',
      workItemId: id,
      name,
      description,
      assistanceMode: false
    })
    const moved = await window.api.projects.request({
      action: 'moveWorkItem',
      workItemId: id,
      lifecycleState: 'implementing',
      itemOrder: { implementing: [id] }
    })
    if (!moved.ok) throw new Error(moved.error)
  })
  await page.getByRole('button', { name: 'ClickUp notices (1)', exact: true }).click()
  await expect(
    page.getByText('Update ClickUp right after each stage change in E2E project?')
  ).toBeVisible()
}
