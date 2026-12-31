import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import { page, test } from './support/app'
import { createRepository, git } from './support/repository'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { createAndOpenProject, sendMessage } from './support/steps'

const prompt = 'Fix the tray icon'
const message = (): Locator => page.getByRole('textbox', { name: 'Message', exact: true })
const refusal = (): Locator => page.locator('.conversation-composer').getByRole('alert')
const stop = (): Locator => page.getByRole('button', { name: 'Stop', exact: true })

async function choose(select: string, option: string): Promise<void> {
  await page.getByRole('combobox', { name: select, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** Opens a new Conversation on `main`, next to a `spike/tray` that changes `notes.txt`. */
async function openConversation(): Promise<string> {
  const repository = await createRepository({ 'notes.txt': 'main' })
  git(repository, 'switch', '-c', 'spike/tray')
  await writeFile(join(repository, 'notes.txt'), 'tray')
  git(repository, 'commit', '-am', 'Tray notes')
  git(repository, 'switch', 'main')
  await createAndOpenProject(repository)
  await restoreProjectConversation(page)
  await choose('Permission level', 'Allow safe')
  await expect(page.getByRole('combobox', { name: 'Branch', exact: true })).toHaveValue('main')
  return repository
}

const conversationCount = (): Promise<number> =>
  page.evaluate(async () => {
    const reply = await window.api.conversations.request({ action: 'list' })
    return reply.ok ? reply.conversations.length : -1
  })

test('a checkout that moved in a terminal asks where to continue', async () => {
  const repository = await openConversation()
  const branch = (): string => git(repository, 'branch', '--show-current')
  git(repository, 'switch', 'spike/tray')
  await sendMessage(prompt)
  const dialog = page.getByRole('dialog', { name: 'Checkout changed', exact: true })
  await expect(dialog).toContainText('The checkout is now on spike/tray.')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(message()).toHaveText(prompt)
  expect(branch()).toBe('spike/tray')
  expect(await conversationCount()).toBe(0)

  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await dialog.getByRole('button', { name: 'Continue on spike/tray', exact: true }).click()
  await expect(message()).toHaveText('')
  await expect(page.getByRole('combobox', { name: 'Branch', exact: true })).toHaveValue(
    'spike/tray'
  )
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(stop()).toHaveCount(0)
  expect(branch()).toBe('spike/tray')

  git(repository, 'switch', 'main')
  await sendMessage(prompt)
  await dialog.getByRole('button', { name: 'Switch to spike/tray and send', exact: true }).click()
  await expect(message()).toHaveText('')
  await expect.poll(branch).toBe('spike/tray')
})

test('a second Conversation waits for the one that writes in the checkout', async () => {
  const repository = await openConversation()
  await sendMessage('Startup research MENU_WAIT')
  await expect(stop()).toBeVisible()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  await choose('Permission level', 'Allow safe')
  await choose('Branch', 'spike/tray')
  await sendMessage(prompt)
  await expect(refusal()).toContainText('Startup research MENU_WAIT is working here.')
  await expect(message()).toHaveText(prompt)
  expect(git(repository, 'branch', '--show-current')).toBe('main')

  await refusal().getByRole('button', { name: 'Open Conversation', exact: true }).click()
  await expect(
    page.getByRole('tab', { name: 'Startup research MENU_WAIT', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'New conversation', exact: false }).click()
  await choose('Permission level', 'Restricted')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(message()).toHaveText('')
  await expect(refusal()).toHaveCount(0)
  await expect(
    page
      .getByRole('region', { name: 'Conversation messages', exact: true })
      .getByText('Retained response', { exact: true })
  ).toBeVisible()
  expect(git(repository, 'branch', '--show-current')).toBe('main')
})

test('a switch that would overwrite local changes names the files', async () => {
  const repository = await openConversation()
  await writeFile(join(repository, 'notes.txt'), 'my edit')
  await choose('Branch', 'spike/tray')
  await sendMessage(prompt)
  await expect(refusal()).toContainText('notes.txt')
  await expect(message()).toHaveText(prompt)
  expect(git(repository, 'branch', '--show-current')).toBe('main')
  expect(git(repository, 'status', '--short')).toBe('M notes.txt')
  await refusal().getByRole('button', { name: 'Open Changes', exact: true }).click()
  await expect(
    page
      .getByRole('complementary', { name: 'Supporting panel', exact: true })
      .getByRole('tab', { name: 'Changes', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
})
