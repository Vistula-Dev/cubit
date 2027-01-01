import { expect } from '@playwright/test'
import { createConflict, failCheck, openReviewedPullRequest } from '../support/reviewedPullRequest'

const log = [
  '##[group]Run pnpm test',
  'FAIL tests/date.test.ts',
  '  expected "New text", received "Old text"',
  '  API_TOKEN=this-must-not-reach-the-agent',
  '##[error]Process completed with exit code 1.'
]
  .map((line) => `2027-01-01T00:39:12.2409275Z ${line}`)
  .join('\n')

/** Show a reviewed pull request that conflicts with `main` and whose required check failed. */
export async function openDemo(): Promise<void> {
  const { github, bare } = await openReviewedPullRequest()
  await failCheck('build', log)
  await createConflict(bare)
  await github.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await github
    .getByRole('group', { name: 'Required checks', exact: true })
    .locator('summary')
    .click()
  await expect(github.getByRole('button', { name: 'Fix with agent… (build)' })).toBeEnabled()
}
