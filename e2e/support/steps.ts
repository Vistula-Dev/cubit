import { expect } from '@playwright/test'
import { page } from './app'

export async function openProjectSection(title: string): Promise<void> {
  await page.getByRole('region', { name: title, exact: true }).locator('summary').click()
}

export async function topMenuAction(menu: string, action: string): Promise<void> {
  await page.getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

export async function openInboxMenu(): Promise<void> {
  const go = page.getByRole('button', { name: 'Go', exact: true })
  if (await go.isVisible()) {
    await go.click()
  } else {
    await page.getByRole('button', { name: 'Application menu', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Go', exact: true }).hover()
  }
  await page.getByRole('menuitem', { name: 'Inbox', exact: true }).click()
}

export async function editIdeaSpecification(): Promise<void> {
  const edit = page.getByRole('button', { name: 'Edit specification', exact: true })
  if (await edit.count()) await edit.click()
}

export async function openIdeaSpecification(edit = false): Promise<void> {
  const sidebar = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await sidebar.getByRole('tab', { name: 'Idea', exact: true }).click()
  await sidebar.getByRole('button', { name: /^(Draft|Open) specification$/ }).click()
  if (edit) await editIdeaSpecification()
}

export async function openIdeas(): Promise<void> {
  await expect(page.locator('[aria-label="Workspace editors"]')).toBeAttached()
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
}

export async function createIdea(objective: string, title?: string): Promise<void> {
  await expect(page.locator('[aria-label="Workspace editors"]')).toBeAttached()
  await page
    .getByRole('region', { name: 'Ideas', exact: true })
    .getByRole('button', { name: 'New Idea', exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: 'New Idea', exact: true })
  await dialog.getByRole('textbox', { name: 'What’s your idea?', exact: true }).fill(objective)
  if (title) {
    await dialog.getByRole('button', { name: 'Add a title', exact: true }).click()
    await dialog.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
  }
  await dialog.getByRole('button', { name: 'Save & discuss', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

export async function openProjectCreation(): Promise<void> {
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('E2E project')
}

export async function createWorkItem(prompt: string, repository = process.cwd()): Promise<void> {
  await openProjectCreation()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(repository)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await page.getByRole('button', { name: 'New Work Item' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(prompt)
  await dialog.getByRole('button', { name: 'Create Work Item' }).click()
  await page.getByRole('main').getByText(prompt, { exact: true }).click()
}

export async function createProject(repository = process.cwd()): Promise<void> {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(repository)
  await dialog.getByRole('button', { name: 'Create' }).click()
}

export async function createAndOpenProject(repository?: string): Promise<void> {
  await createProject(repository)
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
}

export async function sendMessage(message: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(message)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

/** Saves the latest answer of the open Idea discussion as a finding. */
export async function saveLatestFinding(text: string): Promise<void> {
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await messages.getByText('Retained response', { exact: true }).last().hover()
  await messages.getByRole('button', { name: 'Save finding', exact: true }).last().click()
  const dialog = page.getByRole('dialog', { name: 'Save a finding', exact: true })
  await dialog.getByRole('textbox', { name: 'Proposed finding', exact: true }).fill(text)
  await dialog.getByRole('button', { name: 'Save finding', exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** Attaches the Project that `createProject` made to the open Idea. */
export async function attachProjectToIdea(): Promise<void> {
  const sidebar = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await sidebar.getByRole('tab', { name: 'Idea', exact: true }).click()
  await sidebar.getByRole('button', { name: 'Attach Project', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Project context', exact: true })
  await dialog.getByRole('combobox', { name: 'Attach existing Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()
  await dialog.getByRole('button', { name: 'Attach Project', exact: true }).click()
  await expect(dialog).toBeHidden()
}
