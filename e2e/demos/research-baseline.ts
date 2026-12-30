import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { app, page } from '../support/app'
import { createRepository, git } from '../support/repository'
import {
  attachProjectToIdea,
  createIdea,
  createProject,
  saveLatestFinding,
  sendMessage
} from '../support/steps'

/** Findings from before and after a repository was attached, and a Turn during which it changed. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const repository = await createRepository({ 'login.ts': 'login', 'session.ts': 'session' })
  git(repository, 'switch', '-c', 'dev')
  await writeFile(join(repository, 'login.ts'), 'edited')
  await writeFile(join(repository, 'session.ts'), 'edited')
  await createProject(repository)

  await createIdea('Make the login recover from errors', 'Login recovery')
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await sendMessage('What should happen when the login fails?')
  await expect(messages.getByText('Retained response', { exact: true })).toHaveCount(1)
  await saveLatestFinding('People expect the login to try again')

  await attachProjectToIdea()
  await sendMessage('Does the login retry?')
  await expect(messages.getByText('Retained response', { exact: true })).toHaveCount(2)
  await saveLatestFinding('The login has no retry')

  // The fake Codex answers this message for two seconds.
  await sendMessage('STREAM_PROBE')
  await expect(messages.getByText('First', { exact: true })).toBeVisible()
  git(repository, 'commit', '--all', '--message', 'Retry the login')
  await expect(messages.getByText(/changed during research$/)).toBeVisible()
}
