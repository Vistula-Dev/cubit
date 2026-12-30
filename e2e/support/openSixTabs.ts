import { expect } from '@playwright/test'
import { app, page } from './app'
import { importFakeClickUpTask, installFakeClickUp } from './fakeClickUp'
import { createAndOpenProject, createIdea, openInboxMenu } from './steps'

/** Opens a clean Inbox and five edited tabs beside the pinned Project. */
export async function openSixTabs(repository?: string): Promise<void> {
  await createAndOpenProject(repository)
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  const project = tabs.getByRole('tab', { name: 'E2E project', exact: true })
  await project.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Pin Tab', exact: true }).click()
  await installFakeClickUp(app!, { name: 'Imported task' })
  await importFakeClickUpTask(page, 'incoming1', { implementing: 'building' })
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    for (const name of ['Sign in', 'Sign out']) {
      const reply = await window.api.projects.request({
        action: 'createWorkItem',
        projectId: state.projects[0].id,
        name,
        description: '',
        assistanceMode: false,
        lifecycleState: 'draft'
      })
      if (!reply.ok) throw new Error(reply.error)
    }
  })
  await openInboxMenu()
  await tabs.getByRole('tab', { name: 'Inbox', exact: true }).dblclick()
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  for (const [item, edited] of [
    ['Imported task', 'Reworded task'],
    ['Sign in', 'Sign in'],
    ['Sign out', '']
  ]) {
    await project.click()
    await page.getByRole('main').getByText(item, { exact: true }).click()
    await tabs.getByRole('tab', { name: item, exact: true }).dblclick()
    await expect(name).toHaveValue(item)
    if (edited !== item) await name.fill(edited)
  }
  await project.click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await tabs.getByRole('tab', { name: 'Edit E2E project', exact: true }).dblclick()
  await name.fill('')
  await createIdea('Replace passwords', 'Passkeys')
  await tabs.getByRole('tab', { name: 'Passkeys', exact: true }).dblclick()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Compare the options')
  // Typing in another window leaves this edit unsaved, because no field here loses focus.
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const { id } = state.workItems.find(({ name }) => name === 'Sign in')!
    const reply = await window.api.liveDrafts.request({
      action: 'change',
      document: { kind: 'workItem', id },
      field: 'name',
      edit: { value: 'Sign in with a passkey', base: 'Sign in' },
      revision: 0
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await expect(tabs.getByRole('tab')).toHaveCount(7)
}
