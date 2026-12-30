import { expect } from '@playwright/test'
import { page } from './app'

export async function openProjectSection(title: string): Promise<void> {
  await page.getByRole('region', { name: title, exact: true }).locator('summary').click()
}

export async function topMenuAction(menu: string, action: string): Promise<void> {
  await page.getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

export async function showSpecificationView(view: 'Structured' | 'Document'): Promise<void> {
  await page
    .getByRole('radiogroup', { name: 'Specification view', exact: true })
    .getByText(view, { exact: true })
    .click()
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
  await showSpecificationView('Structured')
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
