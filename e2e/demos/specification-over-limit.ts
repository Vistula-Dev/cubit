import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import {
  adoptDecisions,
  createIdea,
  exceedDiscussionLimit,
  openIdeaSpecification
} from '../support/steps'

/** Show the start page of a Specification whose discussion is too long for an AI draft. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Open any file with one shortcut', 'File shortcut')
  await exceedDiscussionLimit()
  await adoptDecisions([
    'Decision: Ctrl+K opens the file search',
    'Recent files come first\n\n## Open risks\nLarge folders may be slow',
    'Constraint: The index stays on this computer'
  ])
  await openIdeaSpecification()
  await expect(
    page.getByText('This discussion exceeds the 100 KB limit for AI drafts.', { exact: true })
  ).toBeVisible()
}
