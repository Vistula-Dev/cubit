import { expect } from '@playwright/test'
import { page } from '../support/app'
import { openRevisionComparison } from '../support/steps'

/** Two saved revisions of an Idea that differ by a move, edits, additions and removals. */
export async function openDemo(): Promise<void> {
  await openRevisionComparison()
  await expect(
    page.getByRole('group', { name: 'Changes between the revisions', exact: true })
  ).toBeVisible()
}
