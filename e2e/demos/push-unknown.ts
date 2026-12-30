import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { app, page, userData } from '../support/app'
import { installFakeGitHub } from '../support/fakeGitHub'
import {
  connectGitHubRemote,
  createRepository,
  cutConnectionAfterPush
} from '../support/repository'
import { createWorkItem } from '../support/steps'

/** A push that GitHub received, but whose answer was lost. */
export async function openDemo(): Promise<void> {
  // The fake Codex recognises this name.
  const name = 'Push loses its answer'
  await writeFile(join(userData, 'answer-estimates'), '')
  const repository = await createRepository()
  const bare = connectGitHubRemote(repository, 'octocat/repo', ['main', 'dev'])
  cutConnectionAfterPush(repository, bare)
  await installFakeGitHub(app!, {
    repository: {
      id: 5,
      name: 'repo',
      owner: { login: 'octocat' },
      default_branch: 'dev',
      permissions: { push: true }
    },
    bare,
    issues: [],
    pullRequests: []
  })
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 1000))
  await createWorkItem(name, repository)
  const main = page.getByRole('main')
  const section = main.getByRole('region', { name: 'Work Item GitHub', exact: true })
  await section.getByRole('button', { name: 'Open details', exact: true }).click()
  await page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('button', { name: 'Set up pull requests', exact: true })
    .click()
  const setup = page.getByRole('dialog', { name: 'Set up pull requests', exact: true })
  await setup.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(setup).toBeHidden()

  // Starting the implementation publishes the new branch.
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await page.getByRole('button', { name: 'Start planning', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start planning', exact: true })
    .getByRole('button', { name: 'Start planning', exact: true })
    .click()
  await page
    .getByRole('group', { name: 'Implementation plan actions', exact: true })
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click({ timeout: 15_000 })
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  // The implementation opens its own tab, so the Work Item is selected after it has finished.
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeVisible({ timeout: 20_000 })
  await page.getByRole('tab', { name, exact: true }).first().click()
  await section.scrollIntoViewIfNeeded()
  await expect(section.getByText('Result unknown', { exact: true })).toBeVisible({
    timeout: 20_000
  })
  console.log(`\nDelete this file to connect to GitHub again: ${bare}-offline`)
}
