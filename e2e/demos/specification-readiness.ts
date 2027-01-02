import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { openOutdatedSpecification } from '../support/steps'

/** Show a Specification with a changed answer, an uncovered decision and an optional question. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openOutdatedSpecification()
  const readiness = page.getByRole('group', { name: 'Review readiness', exact: true })
  await expect(readiness.getByRole('region', { name: '3 to resolve', exact: true })).toBeVisible()
  await readiness.scrollIntoViewIfNeeded()
}
