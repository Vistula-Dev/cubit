import { expect } from '@playwright/test'
import { page } from '../support/app'
import { createRepository } from '../support/repository'
import { createWorkItem } from '../support/steps'

/** A description draft that is saved after the same description changed elsewhere. */
export async function openDemo(): Promise<void> {
  await createWorkItem('Export settings', await createRepository())
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  await description.fill('Export the settings as YAML, so people can edit them by hand.')

  // This is the request that a second window sends when it saves the same description.
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const [{ id, description }] = state.workItems
    const reply = await window.api.projects.request({
      action: 'editWorkItem',
      workItemId: id,
      description: '<p>Export the settings as TOML, to match the other tools.</p>',
      base: { description }
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await details.getByRole('textbox', { name: 'Name', exact: true }).focus()
  await expect(page.getByRole('dialog', { name: 'Compare versions', exact: true })).toContainText(
    'TOML'
  )
}
