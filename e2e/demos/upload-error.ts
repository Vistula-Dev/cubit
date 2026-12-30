import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { changeFakeClickUp, installFakeClickUp } from '../support/fakeClickUp'
import { createRepository } from '../support/repository'
import { createAndOpenProject, openProjectSection } from '../support/steps'

export async function openDemo(): Promise<void> {
  await createAndOpenProject(await createRepository())
  await installFakeClickUp(app!, { name: 'Imported task' })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('tab', { name: 'Integrations', exact: true }).click()
  await settings.getByLabel('Personal ClickUp API token').fill('pk_e2e_token')
  await settings.getByRole('button', { name: 'Connect ClickUp', exact: true }).click()
  await expect(settings.getByText('Connected to ClickUp', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('ClickUp')
  const section = page.getByRole('region', { name: 'Project task source', exact: true })
  await section.getByRole('button', { name: 'Add list', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Add ClickUp list', exact: true })
  await add.getByRole('textbox', { name: 'ClickUp List link or ID' }).fill('100')
  await add.getByRole('button', { name: 'Add list', exact: true }).click()
  await expect(section.getByRole('cell', { name: 'Team delivery', exact: true })).toBeVisible()
  await section.getByRole('button', { name: 'Import ClickUp task', exact: true }).click()
  const importing = page.getByRole('dialog', { name: 'Import ClickUp task', exact: true })
  await importing.getByRole('textbox', { name: 'ClickUp task URL or ID' }).fill('incoming1')
  await importing.getByRole('button', { name: 'Preview task import', exact: true }).click()
  const preview = importing.getByLabel('ClickUp linking preview')
  await preview.getByRole('checkbox').check()
  await preview.getByRole('button', { name: 'Import reviewed task', exact: true }).click()
  await expect(importing).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('main').getByText('Imported task', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  await details.getByRole('textbox', { name: 'Name', exact: true }).fill('Edited task')
  await changeFakeClickUp(app!, { offline: true })
  await details.getByRole('button', { name: 'Upload to ClickUp', exact: true }).click()
  await expect(details.getByRole('alert')).toContainText(
    'Not uploaded: ClickUp could not be reached'
  )
}
