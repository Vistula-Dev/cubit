import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import { implementationPlanSections } from '../../src/shared/workItems/implementationPlan'
import { app, page, userData } from './app'
import { changeFakeGitHub, installFakeGitHub } from './fakeGitHub'
import { connectGitHubRemote, createRepository, git, writeFiles } from './repository'
import { createWorkItem } from './steps'

const plan = implementationPlanSections
  .map((heading) => `## ${heading}\n\n1. Add the example.`)
  .join('\n\n')

/** Makes the fake Codex answer with a plan. The message box would reformat its headings. */
async function proposePlan(): Promise<void> {
  await page.evaluate(async (prompt) => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const list = await window.api.conversations.request({
      action: 'list',
      projectId: state.projects[0].id
    })
    if (!list.ok) throw new Error(list.error)
    const sent = await window.api.conversations.request({
      action: 'send',
      conversationId: list.conversations[0].id,
      prompt
    })
    if (!sent.ok) throw new Error(sent.error)
  }, `PLAN_RESPONSE:${plan}`)
}

/** Plans and implements the open Work Item with the fake Codex, and finishes its Review report. */
async function reachReview(): Promise<void> {
  // Planning starts only after a difficulty estimate, which the fake Codex gives only when asked.
  await writeFile(join(userData, 'answer-estimates'), '')
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await page.getByRole('button', { name: 'Start planning', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start planning', exact: true })
    .getByRole('button', { name: 'Start planning', exact: true })
    .click()
  // A message sent before the first answer ends would steer that Turn instead.
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await proposePlan()
  await page.getByRole('button', { name: 'Accept implementation plan', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await page.getByRole('button', { name: 'Accept implementation', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start review', exact: true })
    .getByRole('button', { name: 'Accept and review', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Prepare pull request…', exact: true })
  ).toBeEnabled({ timeout: 30_000 })
}

/** Connects the only Project to the fake GitHub and delivers through it. */
async function connectProject(): Promise<void> {
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const projectId = state.projects[0].id
    const edited = await window.api.projects.request({
      action: 'edit',
      projectId,
      delivery: 'github',
      base: {}
    })
    if (!edited.ok) throw new Error(edited.error)
    const bound = await window.api.integrations.github.request({
      action: 'bind',
      projectId,
      remote: 'origin',
      baseBranch: 'main',
      mergeMethod: 'squash',
      autoMerge: false,
      pushTimeoutMinutes: 2
    })
    if (!bound.ok) throw new Error(bound.error)
  })
}

/** Reaches an open pull request of a reviewed Work Item and returns its panel. */
export async function openReviewedPullRequest(): Promise<{ github: Locator; bare: string }> {
  const repository = await createRepository()
  const bare = connectGitHubRemote(repository, 'octocat/repo', ['main'])
  await installFakeGitHub(app!, {
    repository: {
      id: 5,
      name: 'repo',
      owner: { login: 'octocat' },
      default_branch: 'main',
      permissions: { push: true }
    },
    bare,
    issues: [],
    pullRequests: []
  })
  await app!.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1500, 950)
  })
  await createWorkItem('Add an example', repository)
  await connectProject()
  await reachReview()
  await page.getByRole('button', { name: 'Prepare pull request…', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await github.getByRole('button', { name: 'Create pull request…', exact: true }).click()
  const publication = page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
  await publication.getByRole('checkbox', { name: 'Create as draft' }).uncheck()
  await publication
    .getByRole('button', { name: 'Push changes and create pull request', exact: true })
    .click()
  await expect(github).toContainText('#42')
  return { github, bare }
}

/** Lets a required check fail on GitHub, with this log. */
export async function failCheck(name: string, log: string): Promise<void> {
  await changeFakeGitHub((state) => {
    state.checks = [
      { id: 7, name, conclusion: 'failure', required: true, log },
      { id: 8, name: 'types', conclusion: 'success', required: true, log: '' }
    ]
  })
}

/** Changes the files of the pull request on `main` too, and returns their names. */
export async function createConflict(bare: string): Promise<string[]> {
  const head = git(bare, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/cubit')
  const files = git(bare, 'diff', '--name-only', `main...${head}`).split('\n')
  const clone = join(userData, 'colleague')
  execFileSync('git', ['clone', '--branch', 'main', bare, clone], { windowsHide: true })
  git(clone, 'config', 'user.name', 'Colleague')
  git(clone, 'config', 'user.email', 'colleague@example.com')
  await writeFiles(clone, Object.fromEntries(files.map((file) => [file, 'Changed on main.\n'])))
  git(clone, 'add', '.')
  git(clone, 'commit', '-m', 'Change the same files')
  git(clone, 'push', 'origin', 'main')
  await changeFakeGitHub(({ pullRequests: [pr] }) => (pr.mergeable_state = 'dirty'))
  return files
}
