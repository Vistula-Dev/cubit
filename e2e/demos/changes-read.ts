import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { page } from '../support/app'
import { createRepository, git, writeFiles } from '../support/repository'
import { restoreProjectConversation } from '../support/restoreProjectConversation'
import { createAndOpenProject } from '../support/steps'

/**
 * Shows the Changes panel with a file in a merge conflict and one above 10 MB, after Git stopped
 * working. The terminal says how to repair it.
 */
export async function openDemo(): Promise<void> {
  const repository = await createRepository({
    'conflict.txt': 'base\n',
    'large.txt': 'base\n',
    'small.txt': 'before\n'
  })
  git(repository, 'switch', '-c', 'other')
  await writeFiles(repository, { 'conflict.txt': 'theirs\n' })
  git(repository, 'commit', '-am', 'Theirs')
  git(repository, 'switch', 'main')
  await writeFiles(repository, { 'conflict.txt': 'ours\n' })
  git(repository, 'commit', '-am', 'Ours')
  // Git exits with an error, because the merge stops at the conflict.
  expect(() => git(repository, 'merge', 'other')).toThrow()
  await writeFiles(repository, {
    'large.txt': 'content\n'.repeat(1_500_000),
    'small.txt': 'after\n'
  })

  await createAndOpenProject(repository)
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  for (const [name, content] of [
    ['conflict.txt', 'In conflict'],
    ['large.txt', 'Content not shown (11.4 MB)'],
    ['small.txt', 'after']
  ]) {
    const file = right.getByRole('group', { name: `Git diff for ${name}` })
    await file.getByText(name, { exact: true }).click()
    await expect(file).toContainText(content)
  }

  const index = join(repository, '.git/index')
  await rename(index, `${index}.kept`)
  await writeFile(index, 'broken')
  await expect(right.getByRole('alert')).toContainText('Changes could not be checked.')
  console.log(`\nTo repair Git, run: mv "${index}.kept" "${index}"`)
}
