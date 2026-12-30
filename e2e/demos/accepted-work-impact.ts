import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository } from '../support/repository'
import {
  createIdea,
  createProject,
  editIdeaSpecification,
  openIdeaSpecification
} from '../support/steps'

const click = (name: string): Promise<void> =>
  page.getByRole('button', { name, exact: true }).click()

async function createAcceptedWorkItem(): Promise<void> {
  await createProject(await createRepository())
  await createIdea('Keep a usage history', 'Usage history')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep 30 days of history')
  await click('Send')
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  await openIdeaSpecification()
  await click('Save specification draft')
  await click('Review revision 1')
  await click('Generate task breakdown')
  await click('Mark breakdown reviewed')
  await click('Idea overview')
  await click('Attach Project')
  await page.getByRole('combobox', { name: 'Attach existing Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Project context', exact: true })
    .getByRole('button', { name: 'Attach Project', exact: true })
    .click()
  await click('Create local Work Item batch')
  await expect(
    page.getByRole('button', { name: 'Open Work Item: Deliver action indicators', exact: true })
  ).toBeVisible()
}

/** A Work Item accepted under revision 1, while reviewed revision 2 changes and adds scope. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createAcceptedWorkItem()

  await editIdeaSpecification()
  await page
    .getByRole('textbox', { name: 'Requirement R-001', exact: true })
    .fill('Keep 90 days of history')
  await click('Add requirement')
  await page
    .getByRole('textbox', { name: 'Requirement R-002', exact: true })
    .fill('Support a timezone preference')
  await page
    .getByRole('textbox', { name: 'Criterion AC-002', exact: true })
    .fill('Times follow the chosen timezone')
  await click('Save specification draft')
  await click('Review revision 2')

  await expect(
    page.getByRole('region', { name: 'New scope without work', exact: true })
  ).toContainText('Support a timezone preference')
  await page
    .getByRole('heading', { name: 'Accepted work', exact: true })
    .evaluate((element) => element.scrollIntoView({ block: 'start' }))
}
