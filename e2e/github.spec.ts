import { randomUUID } from 'node:crypto'
import { access, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import type {
  GitHubPullRequest,
  GitHubPullRequestRequirements,
  GitHubRequest
} from '../src/shared/integrations/github/contracts'
import type { TerminalRequest } from '../src/shared/terminal'
import { PersistenceService } from '../src/main/persistence/PersistenceService'
import { ProjectService } from '../src/main/projects/ProjectService'
import { implementationPlanSections } from '../src/shared/workItems/implementationPlan'
import { createWorkItemTimelineEntry } from '../src/shared/workItems/workItemTimeline'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import {
  changeFakeGitHub,
  installFakeGitHub,
  readFakeGitHub,
  type FakeGitHubState
} from './support/fakeGitHub'
import {
  connectGitHubRemote,
  createRepository,
  cutConnectionAfterPush,
  git,
  writeFiles
} from './support/repository'
import { createWorkItem } from './support/steps'

test('GitHub summary shows empty branch and PR states and keeps details available', async () => {
  await createWorkItem('Unstarted task')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(summary).toContainText('No branch created')
  await expect(summary).toContainText('Pull requests not configured')
  await expect(summary.getByRole('button', { name: 'Publish branch', exact: true })).toBeDisabled()
  await expect(summary.getByText('Branch not published', { exact: true })).toHaveCount(0)
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  await expect(
    page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  ).toBeVisible()
  await expect(
    page
      .getByRole('complementary', { name: 'Supporting panel', exact: true })
      .getByRole('tab', { name: 'GitHub Pull Request', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
})

/** Creates the branch and worktree of the only Work Item while the app is closed. */
async function prepareWorkspace(): Promise<string> {
  const persistence = new PersistenceService(userData)
  const state = await persistence.load()
  if (!state.ok) throw new Error(state.error.message)
  return new ProjectService(persistence).workspaces.prepare(state.value.workItems[0].id)
}

/** Implements the only Work Item while the app is closed, as an accepted Run leaves it. */
async function acceptImplementation(files: Record<string, string>, title: string): Promise<string> {
  const cwd = await prepareWorkspace()
  await writeFiles(cwd, files)
  git(cwd, 'add', '.')
  git(cwd, 'commit', '-m', title)
  const commit = git(cwd, 'rev-parse', 'HEAD')
  const accepted = createWorkItemTimelineEntry({
    type: 'implementation_accepted',
    description: 'Implementation accepted.',
    payload: { output: 'Implemented.', commit, message: title }
  })
  const saved = await new PersistenceService(userData).update(({ workItems: [item], ...rest }) => ({
    ok: true,
    value: { ...rest, workItems: [{ ...item, timeline: [...item.timeline, accepted] }] }
  }))
  if (!saved.ok) throw new Error(saved.error.message)
  return commit
}

const emptyGitHub: FakeGitHubState = {
  repository: {
    id: 5,
    name: 'repo',
    owner: { login: 'octocat' },
    default_branch: 'dev',
    permissions: { push: true }
  },
  issues: [],
  pullRequests: []
}

test('GitHub integration reuses the CLI account, pushes the branch, and creates a draft PR', async () => {
  test.setTimeout(60_000)
  const repository = await createRepository({ 'src/example.ts': 'one\ntwo\nthree\n' })
  const longTarget =
    'releases/a-very-long-target-branch-name-that-must-remain-visible-in-the-selector'
  const bare = connectGitHubRemote(repository, 'octocat/repo', [
    'main',
    'dev',
    'release',
    longTarget
  ])
  await createWorkItem('GitHub feature', repository)
  await closeApp()
  const commit = await acceptImplementation(
    {
      'src/example.ts': Array.from({ length: 12 }, (_, line) => `line ${line}\n`).join(''),
      'README.md': 'Example\n'
    },
    'Implement feature with a very long commit title that must truncate inside the expandable commit card instead of scrolling horizontally'
  )
  await launchApp()
  await installFakeGitHub(app!, {
    ...emptyGitHub,
    repository: { ...emptyGitHub.repository, allow_auto_merge: true },
    bare
  })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('tab', { name: 'Integrations', exact: true }).click()
  await expect(settings.getByRole('textbox', { name: 'GitHub App client ID' })).toHaveCount(0)
  await expect(settings.getByRole('button', { name: 'Connect GitHub', exact: true })).toHaveCount(0)
  await expect(settings.getByText('@alex', { exact: true })).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'github-account.png') })
  await page.keyboard.press('Escape')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(
    summary.getByRole('button', { name: 'Refresh branch status', exact: true })
  ).toBeVisible()
  await expect(
    summary.getByRole('button', { name: 'Refresh PR status', exact: true })
  ).toBeVisible()
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(github).toContainText('cubit/github-feature')
  await expect(github.getByText('GitHub', { exact: true })).toHaveCount(0)
  await expect(github.getByLabel('PR status', { exact: true })).toHaveCount(0)
  await expect(summary.getByLabel('PR status', { exact: true })).toHaveCount(0)
  await expect(github.getByText('Pull Request', { exact: true })).toBeVisible()
  await expect(
    github.getByRole('button', { name: 'Refresh branch status', exact: true })
  ).toBeVisible()
  await expect(github.getByRole('button', { name: 'Refresh PR status', exact: true })).toBeVisible()
  await expect(github.getByRole('button', { name: 'Open details', exact: true })).toHaveCount(0)
  await expect(github.getByRole('button', { name: 'Publish branch', exact: true })).toBeDisabled()
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Set up pull requests', exact: true })
  await expect(setup.getByText('@alex', { exact: true })).toBeVisible()
  await expect(setup.getByRole('combobox', { name: 'Pull request target branch' })).toHaveValue(
    'dev'
  )
  await expect(setup.getByRole('button', { name: 'Sign in to GitHub', exact: true })).toHaveCount(0)
  await expect(setup.getByRole('button', { name: 'Save settings', exact: true })).toBeEnabled()
  await expect(
    setup.getByRole('button', { name: 'Disconnect repository', exact: true })
  ).toBeDisabled()
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'github-setup.png') })
  await setup.getByRole('switch', { name: 'Auto-merge after successful Review' }).press('Space')
  await setup.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(setup).not.toBeVisible()
  const placeholder = github.getByText('No pull request found', { exact: true })
  await expect(
    github.getByRole('button', { name: 'Link existing pull request', exact: true })
  ).toBeVisible()
  expect(await placeholder.evaluate((element) => element.nextElementSibling?.textContent)).toBe(
    'Link existing pull request'
  )
  await expect(github).not.toContainText('The task branch exists on GitHub.')
  await summary.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(summary.getByRole('button', { name: 'Publish branch', exact: true })).toBeEnabled()
  await summary.getByRole('button', { name: 'Publish branch', exact: true }).click()
  const branchModal = page.getByRole('dialog', { name: 'Publish branch', exact: true })
  await expect(branchModal).toContainText('octocat/repo')
  await expect(branchModal).toContainText('cubit/github-feature')
  await expect(branchModal).toContainText('Commits since this Work Item')
  await expect(branchModal).toContainText(
    'This will push the accepted changes to GitHub and run hooks. No PR will be created yet.'
  )
  await expect(branchModal.getByRole('textbox', { name: 'Pull request title' })).toHaveCount(0)
  await expect(
    branchModal.getByRole('button', { name: 'Create pull request', exact: true })
  ).toHaveCount(0)
  await branchModal.getByRole('button', { name: new RegExp(commit.slice(0, 7)) }).click()
  await expect(branchModal.getByText('src/example.ts', { exact: true })).toBeVisible()
  await expect(branchModal.getByText('README.md', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(branchModal.getByRole('link')).toHaveCount(0)
  await expect(branchModal.getByText('+13', { exact: true })).toBeVisible()
  await expect(branchModal.getByText('-3', { exact: true }).first()).toBeVisible()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-branch-modal.png')
  })
  await branchModal.getByRole('button', { name: 'Push changes', exact: true }).click()
  await expect(branchModal).not.toBeVisible()
  expect(git(bare, 'rev-parse', 'refs/heads/cubit/github-feature')).toBe(commit)
  await expect(summary).toContainText('No pull request found')
  await expect(
    summary.getByRole('button', { name: 'Create pull request…', exact: true })
  ).toBeEnabled()
  await summary.getByRole('button', { name: 'Create pull request…', exact: true }).click()
  const publication = page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
  await expect(publication.getByRole('button', { name: 'Push changes', exact: true })).toHaveCount(
    0
  )
  const targetBranch = publication.getByRole('combobox', {
    name: 'Pull request target branch',
    exact: true
  })
  await expect(targetBranch).toHaveValue('dev')
  const source = publication.getByText('cubit/github-feature', { exact: true })
  const arrow = publication.getByLabel('into', { exact: true })
  await expect
    .poll(async () =>
      Math.abs((await targetBranch.boundingBox())!.y - (await source.boundingBox())!.y)
    )
    .toBeLessThan(20)
  expect(Math.abs((await arrow.boundingBox())!.y - (await source.boundingBox())!.y)).toBeLessThan(
    20
  )
  expect((await targetBranch.boundingBox())!.width).toBeGreaterThanOrEqual(200)
  await targetBranch.click()
  const longOption = page.getByRole('option', { name: longTarget, exact: true })
  await expect(longOption).toBeVisible()
  expect((await page.getByRole('listbox').boundingBox())!.width).toBeGreaterThanOrEqual(200)
  expect(await longOption.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true
  )
  await longOption.click()
  await expect(targetBranch).toHaveValue(longTarget)
  await publication.getByRole('textbox', { name: 'Pull request title' }).fill('Reviewed feature')
  await publication
    .getByRole('textbox', { name: 'Pull request description' })
    .fill('## Verification\n\n**Tested changes**\n\n- Build passed\n- Tests passed')
  await expect(
    publication.getByRole('button', { name: 'Create pull request', exact: true })
  ).toBeEnabled()
  await expect(publication.getByRole('checkbox', { name: 'Create as draft' })).toBeChecked()
  await expect(publication).toContainText('Drafts are not merged automatically.')
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-publication.png')
  })
  await publication.getByRole('button', { name: 'Create pull request', exact: true }).click()
  await expect(publication).not.toBeVisible()
  await expect(github).toContainText('#42')
  await expect(github.getByLabel('PR status', { exact: true })).toHaveText('draft')
  await expect(summary).toContainText('Drafts are not merged automatically.')
  await expect(github).toContainText('Drafts are not merged automatically.')
  await expect(summary).toContainText('Reviewed feature')
  await expect(summary.getByLabel('PR status', { exact: true })).toHaveText('draft')
  await expect(
    github.getByRole('button', { name: 'Link existing pull request', exact: true })
  ).toHaveCount(0)
  await expect(
    summary.getByRole('link', { name: 'View pull request', exact: true })
  ).toHaveAttribute('href', 'https://github.com/octocat/repo/pull/42')
  await expect(github).toContainText('Reviewed feature')
  await expect(
    github.getByRole('heading', { level: 3, name: 'Reviewed feature (#42)', exact: true })
  ).toBeVisible()
  await expect(github.getByRole('heading', { name: 'Verification', exact: true })).toBeVisible()
  await expect(github.locator('strong')).toHaveText('Tested changes')
  await expect(github.getByRole('listitem')).toHaveText(['Build passed', 'Tests passed'])
  await expect(github).toContainText(longTarget)
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-pull-request.png')
  })
  await expect(
    github.getByRole('button', { name: 'Review and push changes', exact: true })
  ).toBeEnabled()
  await expect(github.getByRole('link', { name: 'View pull request' })).toHaveAttribute(
    'href',
    'https://github.com/octocat/repo/pull/42'
  )
  await changeFakeGitHub((state) => (state.repository.name = 'unreachable'))
  await github.getByRole('button', { name: 'Refresh PR status' }).click()
  for (const view of [summary, github]) {
    await expect(view).toContainText(/Could not check GitHub\. Showing the state from \d\d:\d\d\./)
    await expect(view).toContainText('#42')
  }
  await changeFakeGitHub((state) => (state.repository.name = 'repo'))
  for (const state of ['open', 'closed', 'merged'] as const) {
    await changeFakeGitHub(({ pullRequests: [pullRequest] }) => {
      pullRequest.draft = false
      pullRequest.state = state === 'open' ? 'open' : 'closed'
      pullRequest.merged_at = state === 'merged' ? new Date().toISOString() : null
    })
    await github.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
    await expect(github.getByLabel('PR status', { exact: true })).toHaveText(state)
    await expect(summary).not.toContainText('Showing the state from')
    await expect(summary.getByLabel('PR status', { exact: true })).toHaveText(state)
    if (state !== 'open') {
      await expect(
        github.getByRole('button', { name: 'Review and push changes', exact: true })
      ).toBeDisabled()
      await expect(github).toContainText(
        `This pull request ${state === 'merged' ? 'has been merged' : 'is closed'}`
      )
    }
    await page.screenshot({
      path: join(process.cwd(), 'output', 'playwright', `github-pr-${state}.png`)
    })
  }
})

for (const { needsPush, skipReview } of [
  { needsPush: false, skipReview: false },
  { needsPush: true, skipReview: false },
  { needsPush: false, skipReview: true }
]) {
  test(`GitHub PR target discovery retries and renders a sole target as text (unpushed=${needsPush}, review override=${skipReview})`, async () => {
    await app!.evaluate(
      ({ ipcMain }, { needsPush, skipReview }) => {
        const fixture = { attempts: 0, selectedBase: '', pushes: 0, summaries: 0 }
        ;(globalThis as unknown as { prTargetFixture: typeof fixture }).prTargetFixture = fixture
        const binding = {
          accountId: 1,
          repositoryId: 5,
          owner: 'octocat',
          repository: 'repo',
          remote: 'origin',
          baseBranch: 'main'
        }
        const approval = {
          headCommit: 'a'.repeat(40),
          branch: 'cubit/single-target',
          binding: { ...binding, autoMerge: true }
        }
        ipcMain.removeHandler('integrations:github')
        ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
          switch (request.action) {
            case 'syncWorkItem':
              return { ok: true, connected: true, branch: approval.branch, pullRequest: null }
            case 'branchStatus':
              return {
                ok: true,
                publication: {
                  ahead: needsPush && fixture.pushes < 2 ? 1 : 0,
                  behind: 0,
                  acceptedCommit: null,
                  latestVersion: null,
                  stagedOnly: false,
                  changedFiles: 0,
                  state: needsPush && fixture.pushes < 2 ? 'unpushed' : 'published',
                  branch: approval.branch,
                  localCommit: approval.headCommit,
                  remoteCommit:
                    needsPush && fixture.pushes < 2 ? 'b'.repeat(40) : approval.headCommit
                }
              }
            case 'preview':
              if (!request.metadataOnly) fixture.summaries++
              if (skipReview && !request.skipReview)
                return {
                  ok: false,
                  error: 'Prepare the completed Review before publishing.',
                  reviewRequired: true
                }
              return {
                ok: true,
                preview: {
                  approval: { ...approval, ...(request.skipReview ? { skipReview: true } : {}) },
                  autoMergeReason: skipReview ? 'Opened without Review.' : undefined,
                  title: 'Single target',
                  body: 'Description',
                  defaultTargetBranch: 'dev',
                  commits: [
                    {
                      hash: approval.headCommit,
                      title: 'Implement single target',
                      files: [{ path: 'file.ts', added: 1, removed: 0 }]
                    }
                  ]
                }
              }
            case 'repository':
              return ++fixture.attempts === 1
                ? { ok: false, error: 'Could not load target branches.' }
                : {
                    ok: true,
                    branches: [approval.branch, 'dev'],
                    defaultBranch: 'dev',
                    mergeOptions: { methods: ['squash'], autoMergeAllowed: false }
                  }
            case 'createPullRequest':
              if (skipReview && !request.approval.skipReview)
                throw new Error('Review override approval missing')
              fixture.selectedBase = request.baseBranch
              return {
                ok: true,
                pullRequest: {
                  number: 42,
                  title: request.title,
                  body: request.body,
                  draft: request.draft,
                  url: 'https://github.com/octocat/repo/pull/42',
                  state: 'open',
                  headBranch: approval.branch,
                  baseBranch: request.baseBranch,
                  headCommit: approval.headCommit,
                  syncedAt: new Date().toISOString()
                }
              }
            case 'publish':
              fixture.pushes++
              return needsPush
                ? fixture.pushes === 1
                  ? { ok: false, error: 'Push rejected; no PR created.' }
                  : { ok: true }
                : { ok: false, error: 'Creating a PR must not push.' }
            default:
              return { ok: false, error: 'Unexpected fixture command' }
          }
        })
      },
      { needsPush, skipReview }
    )
    await createWorkItem('Single target')
    const summary = page
      .getByRole('main')
      .getByRole('region', { name: 'Work Item GitHub', exact: true })
    // The section stops updating while it is off screen, where the loading page may push it.
    await expect(async () => {
      await summary.scrollIntoViewIfNeeded()
      await expect(
        summary.getByRole('button', {
          name: skipReview ? 'Open PR without review' : 'Create pull request…',
          exact: true
        })
      ).toBeEnabled({ timeout: 500 })
    }).toPass({ timeout: 10_000 })
    expect(
      await app!.evaluate(
        () =>
          (globalThis as unknown as { prTargetFixture: { summaries: number } }).prTargetFixture
            .summaries
      )
    ).toBe(0)
    if (skipReview) {
      await expect(
        summary.getByRole('button', { name: 'Create pull request…', exact: true })
      ).toBeDisabled()
      const force = summary.getByRole('button', { name: 'Open PR without review', exact: true })
      await force.click()
      const warning = page.getByRole('dialog', { name: 'Open PR without review?', exact: true })
      await expect(warning.getByRole('alert')).toContainText('unchecked requirements')
      await page.screenshot({
        path: join(process.cwd(), 'output', 'playwright', 'review-override-warning.png')
      })
      await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(
        page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
      ).toHaveCount(0)
      await force.click()
      await warning.getByRole('button', { name: 'Continue without review', exact: true }).click()
    } else await summary.getByRole('button', { name: 'Create pull request…', exact: true }).click()
    const modal = page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
    const submit = modal.getByRole('button', {
      name: needsPush ? 'Push changes and create pull request' : 'Create pull request',
      exact: true
    })
    await expect(modal.getByRole('alert')).toContainText('Could not load target branches.')
    await expect(submit).toBeDisabled()
    await modal.getByRole('button', { name: 'Retry loading branches', exact: true }).click()
    await expect(modal.getByText('dev', { exact: true })).toBeVisible()
    await expect(
      modal.getByRole('combobox', { name: 'Pull request target branch', exact: true })
    ).toHaveCount(0)
    const draft = modal.getByRole('checkbox', { name: 'Create as draft' })
    await expect(modal).toContainText('Drafts are not merged automatically.')
    await draft.uncheck()
    await expect(modal).toContainText(
      skipReview ? 'Opened without Review.' : 'Will merge automatically once requirements pass'
    )
    if (skipReview)
      await page.screenshot({
        path: join(process.cwd(), 'output', 'playwright', 'review-override-pr.png')
      })
    await submit.click()
    if (needsPush) {
      await expect(modal.getByRole('alert')).toHaveText('Push rejected; no PR created.')
      expect(
        await app!.evaluate(
          () =>
            (globalThis as unknown as { prTargetFixture: { selectedBase: string } }).prTargetFixture
              .selectedBase
        )
      ).toBe('')
      await submit.click()
    }
    await expect(modal).not.toBeVisible()
    expect(
      await app!.evaluate(
        () =>
          (globalThis as unknown as { prTargetFixture: { selectedBase: string; pushes: number } })
            .prTargetFixture
      )
    ).toMatchObject({ selectedBase: 'dev', pushes: needsPush ? 2 : 0 })
  })
}

test('GitHub PR modal moves the target selector to a second line when the source branch is long', async () => {
  const longSource = 'cubit/display-target-branch-in-a-second-line-if-the-so'
  const longTarget =
    'releases/a-very-long-target-branch-name-that-must-remain-visible-in-the-selector'
  await app!.evaluate(
    ({ ipcMain }, { longSource, longTarget }) => {
      const fixture = { selectedBase: '' }
      ;(globalThis as unknown as { longSourceFixture: typeof fixture }).longSourceFixture = fixture
      const binding = {
        accountId: 1,
        repositoryId: 5,
        owner: 'octocat',
        repository: 'repo',
        remote: 'origin',
        baseBranch: 'dev'
      }
      const approval = { headCommit: 'a'.repeat(40), branch: longSource, binding }
      ipcMain.removeHandler('integrations:github')
      ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
        switch (request.action) {
          case 'syncWorkItem':
            return { ok: true, connected: true, branch: approval.branch, pullRequest: null }
          case 'branchStatus':
            return {
              ok: true,
              publication: {
                ahead: 0,
                behind: 0,
                acceptedCommit: null,
                latestVersion: null,
                stagedOnly: false,
                changedFiles: 0,
                state: 'published',
                branch: approval.branch,
                localCommit: approval.headCommit,
                remoteCommit: approval.headCommit
              }
            }
          case 'preview':
            return {
              ok: true,
              preview: {
                approval,
                title: 'Long source branch PR',
                body: 'Description',
                defaultTargetBranch: 'dev',
                commits: [
                  {
                    hash: approval.headCommit,
                    title: 'Wrap long target selector',
                    files: [{ path: 'file.ts', added: 1, removed: 0 }]
                  }
                ]
              }
            }
          case 'repository':
            return {
              ok: true,
              branches: [longSource, 'dev', 'main', longTarget],
              defaultBranch: 'dev',
              mergeOptions: { methods: ['squash'], autoMergeAllowed: false }
            }
          case 'createPullRequest':
            fixture.selectedBase = request.baseBranch
            return {
              ok: true,
              pullRequest: {
                number: 43,
                title: request.title,
                body: request.body,
                draft: request.draft,
                url: 'https://github.com/octocat/repo/pull/43',
                state: 'open',
                headBranch: approval.branch,
                baseBranch: request.baseBranch,
                headCommit: approval.headCommit,
                syncedAt: new Date().toISOString()
              }
            }
          default:
            return { ok: false, error: 'Unexpected fixture command' }
        }
      })
    },
    { longSource, longTarget }
  )
  await createWorkItem('Long source branch')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(async () => {
    await summary.scrollIntoViewIfNeeded()
    await expect(
      summary.getByRole('button', { name: 'Create pull request…', exact: true })
    ).toBeEnabled({ timeout: 500 })
  }).toPass({ timeout: 10_000 })
  await summary.getByRole('button', { name: 'Create pull request…', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
  const source = modal.getByText(longSource, { exact: true })
  const arrow = modal.getByLabel('into', { exact: true })
  const targetBranch = modal.getByRole('combobox', {
    name: 'Pull request target branch',
    exact: true
  })
  await expect(targetBranch).toHaveValue('dev')
  await expect
    .poll(async () => (await targetBranch.boundingBox())!.y - (await source.boundingBox())!.y)
    .toBeGreaterThan(20)
  expect(Math.abs((await arrow.boundingBox())!.y - (await source.boundingBox())!.y)).toBeLessThan(
    20
  )
  expect((await targetBranch.boundingBox())!.width).toBeGreaterThanOrEqual(350)
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-pr-long-source.png')
  })
  await targetBranch.fill('must-remain-visible')
  const longOption = page.getByRole('option', { name: longTarget, exact: true })
  await expect(longOption).toBeVisible()
  await expect(page.getByRole('option', { name: 'main', exact: true })).toHaveCount(0)
  expect((await page.getByRole('listbox').boundingBox())!.width).toBeGreaterThanOrEqual(350)
  expect(await longOption.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true
  )
  await longOption.click()
  await expect(targetBranch).toHaveValue(longTarget)
  await modal.getByRole('button', { name: 'Create pull request', exact: true }).click()
  await expect(modal).not.toBeVisible()
  expect(
    await app!.evaluate(
      () =>
        (globalThis as unknown as { longSourceFixture: { selectedBase: string } }).longSourceFixture
          .selectedBase
    )
  ).toBe(longTarget)
})

test('GitHub PR picker searches repository PRs, explains unrelated branches and retries linking', async () => {
  await app!.evaluate(({ ipcMain }) => {
    let linked = false
    let reads = 0
    let links = 0
    const pr: GitHubPullRequest = {
      number: 42,
      title: 'Fix setup',
      body: 'Already on GitHub',
      url: 'https://github.com/octocat/repo/pull/42',
      state: 'open',
      draft: true,
      headBranch: 'cubit/pr-search',
      baseBranch: 'dev',
      headCommit: 'a'.repeat(40),
      mergeState: null,
      autoMerge: false,
      syncedAt: new Date().toISOString()
    }
    const option = {
      number: pr.number,
      title: pr.title,
      url: pr.url,
      state: pr.state,
      draft: pr.draft,
      headBranch: pr.headBranch,
      baseBranch: pr.baseBranch,
      linkable: true
    }
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'branchStatus':
          return {
            ok: true,
            publication: {
              ahead: 0,
              behind: 0,
              acceptedCommit: null,
              latestVersion: null,
              stagedOnly: false,
              changedFiles: 0,
              state: 'published',
              branch: 'cubit/existing-task',
              localCommit: 'a'.repeat(40),
              remoteCommit: 'a'.repeat(40)
            }
          }
        case 'syncWorkItem':
          return {
            ok: true,
            connected: true,
            branch: pr.headBranch,
            pullRequest: linked ? pr : null
          }
        case 'preview':
          return { ok: false, error: 'Accept the implementation before publishing its changes.' }
        case 'pullRequests':
          if (++reads === 1) return { ok: false, error: 'Could not load repository PRs. Retry.' }
          return {
            ok: true,
            pullRequests: [
              option,
              {
                ...option,
                number: 43,
                title: 'Old unrelated change',
                state: 'merged',
                draft: false,
                headBranch: 'another-task',
                linkable: false
              }
            ]
          }
        case 'linkPullRequest':
          if (request.number !== 42) return { ok: false, error: 'Wrong task branch.' }
          if (++links === 1) return { ok: false, error: 'Could not link PR. Retry.' }
          linked = true
          return { ok: true, pullRequest: pr }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await createWorkItem('GitHub PR search')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await github.getByRole('button', { name: 'Link existing pull request', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Find a pull request', exact: true })
  await expect(picker.getByRole('alert')).toContainText('Could not load repository PRs')
  await picker.getByRole('button', { name: 'Refresh PR list', exact: true }).click()
  const search = picker.getByRole('combobox', { name: 'Repository pull requests', exact: true })
  await search.fill('unrelated')
  await page.getByRole('option', { name: /#43.*Old unrelated change/ }).click()
  await expect(
    picker.getByRole('button', { name: 'Link pull request', exact: true })
  ).toBeDisabled()
  await expect(picker).toContainText('Only a PR from this task’s repository and working branch')
  await search.fill('cubit/pr-search')
  await expect(page.getByRole('option', { name: /#42.*Fix setup/ })).toBeVisible()
  await search.fill('#42')
  await page.getByRole('option', { name: /#42.*Fix setup/ }).click()
  await expect(picker.getByRole('link', { name: 'Open selected PR', exact: true })).toHaveAttribute(
    'href',
    'https://github.com/octocat/repo/pull/42'
  )
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-pr-picker.png')
  })
  await picker.getByRole('button', { name: 'Link pull request', exact: true }).click()
  await expect(picker.getByRole('alert')).toContainText('Could not link PR')
  await expect(search).toHaveValue(/#42/)
  await picker.getByRole('button', { name: 'Link pull request', exact: true }).click()
  await expect(picker).not.toBeVisible()
  await expect(github).toContainText('#42')
  await expect(github.getByLabel('PR status', { exact: true })).toHaveText('draft')
})

test('an open pull request explains why it cannot merge, toggles auto-merge and merges', async () => {
  await app!.evaluate(({ ipcMain }) => {
    const pr: GitHubPullRequest = {
      number: 42,
      title: 'Mergeable change',
      body: '',
      url: 'https://github.com/octocat/repo/pull/42',
      state: 'open',
      draft: false,
      headBranch: 'cubit/merge',
      baseBranch: 'dev',
      headCommit: 'a'.repeat(40),
      mergeState: 'blocked',
      autoMerge: false,
      syncedAt: new Date().toISOString()
    }
    const fixture = { pr, method: '' }
    ;(globalThis as unknown as { mergeFixture: typeof fixture }).mergeFixture = fixture
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'syncWorkItem':
          return {
            ok: true,
            connected: true,
            branch: pr.headBranch,
            pullRequest: pr,
            ...(pr.state === 'open'
              ? {
                  merge: {
                    methods: ['squash', 'rebase'],
                    autoMergeAllowed: true,
                    defaultMethod: 'squash',
                    reviewedCommit: pr.headCommit
                  }
                }
              : {})
          }
        case 'setAutoMerge':
          pr.autoMerge = request.enabled
          return { ok: true, pullRequest: pr, message: 'Auto-merge changed.' }
        case 'mergePullRequest':
          fixture.method = request.method
          pr.state = 'merged'
          return { ok: true, pullRequest: pr, message: 'Pull request merged.' }
        default:
          return { ok: false, error: 'Not part of this test.' }
      }
    })
  })
  await createWorkItem('GitHub merge')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await summary.scrollIntoViewIfNeeded()
  const squash = summary.getByRole('button', { name: 'Squash and merge', exact: true })
  await expect(squash).toBeDisabled()
  await squash.hover({ force: true })
  await expect(page.getByRole('tooltip')).toContainText('Branch protection requirements')

  await summary.getByRole('button', { name: 'Enable auto-merge', exact: true }).click()
  await expect(summary.getByRole('status')).toContainText('Auto-merge is enabled')
  await summary.getByRole('button', { name: 'Cancel auto-merge', exact: true }).click()
  await app!.evaluate(() => {
    ;(
      globalThis as unknown as { mergeFixture: { pr: GitHubPullRequest } }
    ).mergeFixture.pr.mergeState = 'clean'
  })
  await summary.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(squash).toBeEnabled()
  await summary.getByRole('button', { name: 'Choose merge method', exact: true }).click()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-merge.png')
  })
  await page.getByRole('menuitem', { name: 'Rebase and merge', exact: true }).click()
  await summary.getByRole('button', { name: 'Rebase and merge', exact: true }).click()
  await expect(summary.getByLabel('PR status', { exact: true })).toHaveText('merged')
  await expect(
    summary.getByRole('button', { name: 'Choose merge method', exact: true })
  ).toHaveCount(0)
  expect(
    await app!.evaluate(
      () => (globalThis as unknown as { mergeFixture: { method: string } }).mergeFixture.method
    )
  ).toBe('rebase')
})

test('GitHub setup recovers discovery and save failures, resets branches per repository, and cancels safely', async () => {
  await app!.evaluate(({ ipcMain }) => {
    let connected = false
    let discoveryAttempts = 0
    let saveAttempts = 0
    const readiness = { accepted: false }
    ;(globalThis as unknown as { githubReadiness: typeof readiness }).githubReadiness = readiness
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'account':
          return {
            ok: true,
            cliStatus: 'connected',
            account: {
              id: 1,
              login: 'octocat',
              avatarUrl: 'https://avatars.githubusercontent.com/u/1'
            }
          }
        case 'project':
          return {
            ok: true,
            binding: null,
            remotes: [
              { name: 'origin', owner: 'octocat', repository: 'repo' },
              { name: 'upstream', owner: 'octocat', repository: 'other' }
            ]
          }
        case 'repository':
          if (request.remote === 'origin') {
            discoveryAttempts++
            if (discoveryAttempts === 1)
              throw new Error(
                '[{"code":"invalid_union","discriminator":"action","message":"Invalid discriminator value"}]'
              )
            if (discoveryAttempts === 2)
              return {
                ok: false,
                error: 'Could not load branches. Check your connection and retry.'
              }
          }
          return request.remote === 'origin'
            ? {
                ok: true,
                defaultBranch: 'dev',
                branches: ['dev', 'release'],
                mergeOptions: { methods: ['squash'], autoMergeAllowed: false }
              }
            : {
                ok: true,
                defaultBranch: 'main',
                branches: ['main', 'stable'],
                mergeOptions: { methods: ['squash'], autoMergeAllowed: false }
              }
        case 'bind':
          if (request.remote !== 'upstream' || request.baseBranch !== 'main')
            return { ok: false, error: 'The selected branch belongs to a different repository.' }
          if (++saveAttempts === 1)
            return { ok: false, error: 'Repository access changed. Retry saving.' }
          connected = true
          return {
            ok: true,
            binding: {
              accountId: 1,
              repositoryId: 6,
              owner: 'octocat',
              repository: 'other',
              remote: 'upstream',
              baseBranch: 'main'
            }
          }
        case 'branchStatus':
          return {
            ok: true,
            publication: {
              ahead: 0,
              behind: 0,
              acceptedCommit: null,
              latestVersion: null,
              stagedOnly: false,
              changedFiles: 0,
              state: 'published',
              branch: 'cubit/existing-task',
              localCommit: 'a'.repeat(40),
              remoteCommit: 'a'.repeat(40)
            }
          }
        case 'syncWorkItem':
          return { ok: true, connected, branch: 'cubit/setup-recovery', pullRequest: null }
        case 'preview':
          if (!readiness.accepted)
            return { ok: false, error: 'Accept the implementation before publishing its changes.' }
          return {
            ok: true,
            preview: {
              approval: {
                headCommit: 'b'.repeat(40),
                branch: 'cubit/setup-recovery',
                binding: {
                  accountId: 1,
                  repositoryId: 6,
                  owner: 'octocat',
                  repository: 'other',
                  remote: 'upstream',
                  baseBranch: 'main'
                }
              },
              title: 'Ready implementation',
              body: 'Verified changes',
              commits: [
                {
                  hash: 'b'.repeat(40),
                  title: 'Accepted changes',
                  files: [{ path: 'example.ts', added: 1, removed: 0 }]
                }
              ],
              defaultTargetBranch: 'main'
            }
          }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await createWorkItem('GitHub setup recovery')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  const setup = page.getByRole('dialog', { name: 'Set up pull requests', exact: true })
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  const repository = setup.getByRole('combobox', { name: 'Repository', exact: true })
  await expect(repository).toHaveValue('')
  await repository.click()
  await page.getByRole('option', { name: /octocat\/repo.*origin/ }).click()
  await expect(setup.getByRole('alert')).toContainText('Cubit did not answer')
  await expect(setup).not.toContainText('invalid_union')
  await setup.getByRole('button', { name: /Retry/ }).click()
  await expect(setup.getByRole('alert')).toContainText('Could not load branches')
  await setup.getByRole('button', { name: /Retry/ }).click()
  const target = setup.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  await expect(target).toHaveValue('dev')
  await target.fill('release')
  await page.getByRole('option', { name: 'release', exact: true }).click()
  await repository.click()
  await page.getByRole('option', { name: /octocat\/other.*upstream/ }).click()
  await expect(target).toHaveValue('main')
  await setup.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(setup.getByRole('alert')).toContainText('Repository access changed')
  await expect(target).toHaveValue('main')
  await setup.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(setup).not.toBeVisible()
  await expect(
    github.getByRole('button', { name: 'Create pull request…', exact: true })
  ).toBeDisabled()
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  await expect(repository).toHaveValue('')
  await repository.click()
  await page.getByRole('option', { name: /octocat\/other.*upstream/ }).click()
  await expect(target).toHaveValue('main')
  await setup.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(setup).not.toBeVisible()
  await expect(github).toContainText('Accept the implementation before publishing its changes.')
  await expect(
    github.getByRole('button', { name: 'Create pull request…', exact: true })
  ).toBeDisabled()
  await app!.evaluate(() => {
    ;(
      globalThis as unknown as { githubReadiness: { accepted: boolean } }
    ).githubReadiness.accepted = true
  })
  await github.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(
    github.getByRole('button', { name: 'Create pull request…', exact: true })
  ).toBeEnabled()
})

test('GitHub setup shows sign-in before loading repository branches', async () => {
  await app!.evaluate(({ ipcMain }) => {
    let accountChecks = 0
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'account': {
          const connected = ++accountChecks > 1
          return {
            ok: true,
            cliStatus: connected ? 'connected' : 'signed-out',
            account: connected
              ? { id: 1, login: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1' }
              : null
          }
        }
        case 'project':
          return {
            ok: true,
            binding: null,
            remotes: [{ name: 'origin', owner: 'octocat', repository: 'repo' }]
          }
        case 'repository':
          if (accountChecks < 2) return { ok: false, error: 'Branches must wait for sign-in.' }
          return {
            ok: true,
            defaultBranch: 'dev',
            branches: ['dev', 'main'],
            mergeOptions: { methods: ['squash'], autoMergeAllowed: false }
          }
        case 'branchStatus':
          return {
            ok: true,
            publication: {
              ahead: 0,
              behind: 0,
              acceptedCommit: null,
              latestVersion: null,
              stagedOnly: false,
              changedFiles: 0,
              state: 'published',
              branch: 'cubit/existing-task',
              localCommit: 'a'.repeat(40),
              remoteCommit: 'a'.repeat(40)
            }
          }
        case 'syncWorkItem':
          return { ok: true, connected: false, branch: 'cubit/sign-in-first', pullRequest: null }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await createWorkItem('GitHub sign-in first')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Set up pull requests', exact: true })
  await expect(setup.getByRole('button', { name: 'Sign in to GitHub', exact: true })).toBeVisible()
  await expect(setup.getByRole('combobox', { name: 'Repository', exact: true })).toHaveCount(0)
  await expect(
    setup.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  ).toHaveCount(0)
  await setup.getByRole('button', { name: 'Refresh GitHub connection', exact: true }).click()
  await expect(setup.getByText('@octocat', { exact: true })).toBeVisible()
  await expect(
    setup.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  ).toHaveValue('dev')
})

/** The branch publication as the Work Item and the supporting panel show it. */
async function branchViews(): Promise<{ main: Locator; sidebar: Locator }> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 1000))
  const main = page.getByRole('main').getByRole('region', { name: 'Work Item GitHub', exact: true })
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const showRight = page.getByRole('button', {
    name: 'Show right side bar (Ctrl+Alt+B)',
    exact: true
  })
  if (await showRight.count()) await showRight.click()
  await right.getByRole('tab', { name: 'GitHub Pull Request', exact: true }).click()
  // A view that is scrolled out of sight does not refresh.
  await main.scrollIntoViewIfNeeded()
  return { main, sidebar: right.getByRole('region', { name: 'Work Item GitHub', exact: true }) }
}

test('GitHub branch status follows the remote branch in the main window and sidebar', async () => {
  test.setTimeout(60_000)
  const repository = await createRepository({ 'README.md': 'Example\n' })
  const bare = connectGitHubRemote(repository, 'octocat/repo', ['main', 'dev'])
  await createWorkItem('Publication states', repository)
  await closeApp()
  const workspace = await prepareWorkspace()
  await launchApp()
  await installFakeGitHub(app!, { ...emptyGitHub, bare })
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const bound = await window.api.integrations.github.request({
      action: 'bind',
      projectId: state.projects[0].id,
      remote: 'origin',
      baseBranch: 'dev',
      mergeMethod: 'squash',
      autoMerge: false,
      pushTimeoutMinutes: 2
    })
    if (!bound.ok) throw new Error(bound.error)
  })
  const { main, sidebar } = await branchViews()
  // A refresh joins a check that is already running, which may have read the branch before it changed.
  const expectStatus = (label: string): Promise<void> =>
    expect(async () => {
      await sidebar.getByRole('button', { name: 'Refresh branch status', exact: true }).click()
      for (const view of [main, sidebar])
        await expect(view.getByText(label, { exact: true })).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 10_000 })
  await expectStatus('Branch not published')
  for (const view of [main, sidebar])
    await expect(view.getByRole('button', { name: 'Publish branch', exact: true })).toBeDisabled()
  await expect(main).toContainText('Accept the implementation before publishing its changes.')

  const branch = git(workspace, 'branch', '--show-current')
  git(workspace, 'push', bare, `HEAD:refs/heads/${branch}`)
  const published = git(workspace, 'rev-parse', 'HEAD')
  await expectStatus('Up to date on GitHub')
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-branch-publication.png')
  })

  await writeFiles(workspace, { 'README.md': 'Not accepted yet\n' })
  await expectStatus('Up to date on GitHub')
  for (const view of [main, sidebar]) {
    await expect(view).toContainText('1 file changed since the last commit')
    await expect(view.getByRole('button', { name: 'View changes' })).toBeVisible()
  }
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/branch-after.png') })
  for (const message of ['One', 'Two']) git(workspace, 'commit', '--allow-empty', '-m', message)
  await expectStatus('2 commits not pushed')

  git(workspace, 'add', 'README.md')
  git(repository, 'config', 'core.sshCommand', 'exit 1 #')
  await expectStatus('Could not check GitHub')
  for (const view of [main, sidebar])
    await expect(view).toContainText('Could not verify the remote branch.')

  expect(git(bare, 'rev-parse', `refs/heads/${branch}`)).toBe(published)
  await main.getByRole('button', { name: 'View changes' }).click()
  await expect(page.getByRole('combobox', { name: 'Diff scope' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Git diff for README.md' })).toBeVisible()
})

/** Lets IntersectionObserver tell views that they are hidden, after which they send no requests. */
async function hiddenViewsStop(): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  )
}

test('a merge on GitHub completes the Work Item with only the board open', async () => {
  test.setTimeout(60_000)
  const repository = await createRepository({ 'README.md': 'Example\n' })
  const bare = connectGitHubRemote(repository, 'octocat/repo', ['main', 'dev'])
  await createWorkItem('Merged elsewhere', repository)
  await closeApp()
  const sha = await acceptImplementation({ 'README.md': 'Changed\n' }, 'Change')
  await launchApp()
  const pullRequest: FakeGitHubState['pullRequests'][number] = {
    node_id: 'PR_node42',
    number: 42,
    title: 'Change',
    body: '',
    html_url: 'https://github.com/octocat/repo/pull/42',
    state: 'open',
    draft: false,
    merged_at: null,
    head: { ref: '', sha, repo: { id: 5 } },
    base: { ref: 'dev', repo: { id: 5 } }
  }
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await expect(
    page.getByRole('main').getByRole('region', { name: 'Work Item GitHub', exact: true })
  ).toBeHidden()
  await hiddenViewsStop()
  await installFakeGitHub(app!, { ...emptyGitHub, bare })
  const branch = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return state.workItems[0].workspace!.branch
  })
  pullRequest.head.ref = branch
  await changeFakeGitHub((state) => state.pullRequests.push(pullRequest))
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const projectId = state.projects[0].id
    const chosen = await window.api.projects.request({
      action: 'edit',
      projectId,
      delivery: 'github',
      base: {}
    })
    if (!chosen.ok) throw new Error(chosen.error)
    const { github } = window.api.integrations
    const bound = await github.request({
      action: 'bind',
      projectId,
      remote: 'origin',
      baseBranch: 'dev',
      mergeMethod: 'squash',
      autoMerge: false,
      pushTimeoutMinutes: 2
    })
    if (!bound.ok) throw new Error(bound.error)
    const linked = await github.request({
      action: 'linkPullRequest',
      projectId,
      workItemId: state.workItems[0].id,
      number: 42
    })
    if (!linked.ok) throw new Error(linked.error)
  })
  const completions = (): Promise<number> =>
    page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      return state.workItems[0].timeline.filter(({ type }) => type === 'task_completed').length
    })
  expect(await completions()).toBe(0)
  await changeFakeGitHub(({ pullRequests: [pr] }) => {
    pr.state = 'closed'
    pr.merged_at = new Date().toISOString()
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(completions, { timeout: 15_000 }).toBe(1)
})

/** Connects the only Project to the fake GitHub repository. */
async function bindRepository(): Promise<void> {
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const bound = await window.api.integrations.github.request({
      action: 'bind',
      projectId: state.projects[0].id,
      remote: 'origin',
      baseBranch: 'dev',
      mergeMethod: 'squash',
      autoMerge: false,
      pushTimeoutMinutes: 2
    })
    if (!bound.ok) throw new Error(bound.error)
  })
}

/** What the user accepted last in the only Work Item. */
async function acceptedCommit(): Promise<{ commit: string; branch: string }> {
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  if (!state.ok) throw new Error(state.error)
  const { timeline, workspace } = state.workItems[0]
  const accepted = timeline.findLast(({ type }) => type === 'implementation_accepted')
  if (accepted?.type !== 'implementation_accepted') throw new Error('Nothing was accepted.')
  return { commit: accepted.payload!.commit, branch: workspace!.branch }
}

/** Restarts with accepted work in a connected Project, ready to be pushed. */
async function acceptedWork(name: string): Promise<{
  repository: string
  bare: string
  commit: string
  workspace: string
}> {
  const repository = await createRepository({ 'README.md': 'Example\n' })
  const bare = connectGitHubRemote(repository, 'octocat/repo', ['main', 'dev'])
  await createWorkItem(name, repository)
  await closeApp()
  const commit = await acceptImplementation({ 'README.md': 'Changed\n' }, 'Change')
  const workspace = await prepareWorkspace()
  await launchApp()
  await installFakeGitHub(app!, { ...emptyGitHub, bare })
  await bindRepository()
  return { repository, bare, commit, workspace }
}

/** Starts a push in its dialog and closes the dialog without waiting for the result. */
async function pushAndCloseDialog(section: Locator): Promise<void> {
  // A section that is scrolled out of sight does not refresh.
  await section.scrollIntoViewIfNeeded()
  const publish = section.getByRole('button', { name: 'Publish branch', exact: true })
  await expect(publish).toBeEnabled({ timeout: 15_000 })
  await publish.click()
  const dialog = page.getByRole('dialog', { name: 'Publish branch', exact: true })
  await dialog.getByRole('button', { name: 'Push changes', exact: true }).click()
  await expect(dialog.getByText('Pushing', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
}

async function writePrePushHook(repository: string, script: string): Promise<void> {
  await writeFile(join(repository, '.git', 'hooks', 'pre-push'), `#!/bin/sh\n${script}\n`, {
    mode: 0o755
  })
}

const pushedCommits = (): Promise<string[]> =>
  page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return state.workItems[0].timeline.flatMap((entry) =>
      entry.type === 'changes_pushed_to_github' ? [entry.payload.commit] : []
    )
  })

test('a push continues without its dialog, and a lost answer is checked in both windows', async () => {
  test.setTimeout(90_000)
  const { repository, bare, commit, workspace } = await acceptedWork('Lost answer')
  const reconnect = cutConnectionAfterPush(repository, bare)
  // Slow enough to see the step after the dialog was closed.
  await writePrePushHook(repository, 'sleep 4')
  const opened = app!.waitForEvent('window')
  await page.getByRole('tab', { name: 'Lost answer', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const second = await opened
  const sections = [page, second].map((window) =>
    window.getByRole('main').getByRole('region', { name: 'Work Item GitHub', exact: true })
  )
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.setSize(1600, 1000))
  )
  await pushAndCloseDialog(sections[0])
  for (const section of sections)
    await expect(section.getByText('Pushing', { exact: true })).toBeVisible()
  for (const section of sections) {
    await expect(section.getByText('Result unknown', { exact: true })).toBeVisible({
      timeout: 20_000
    })
    // Opening the dialog can reset the floating window's scroll position.
    // Branch checks resume when the section comes back into view.
    await section.scrollIntoViewIfNeeded()
    await expect(section).toBeInViewport()
    await expect(section.getByText('Could not check GitHub', { exact: true })).toBeVisible({
      timeout: 20_000
    })
    await expect(section.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0)
    await expect(
      section.getByRole('button', { name: 'Publish branch', exact: true })
    ).toBeDisabled()
  }
  expect(await pushedCommits()).toEqual([])
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'push-unknown.png') })

  await reconnect()
  await sections[0].getByRole('button', { name: 'Check GitHub', exact: true }).click()
  // Recording the push updates the timeline, which can move the section off screen.
  for (const section of sections)
    await expect(async () => {
      await section.scrollIntoViewIfNeeded()
      await expect(section).toContainText(
        `Pushed 1 commit to octocat/repo at ${commit.slice(0, 7)}`,
        { timeout: 2_000 }
      )
    }).toPass({ timeout: 15_000 })
  expect(await pushedCommits()).toEqual([commit])
  await expect(
    sections[0].getByRole('button', { name: 'Create pull request…', exact: true })
  ).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'push-pushed.png') })

  // With a newer commit on this computer, the success is no longer the latest news.
  // Cubit reads the worktree meanwhile, which can lock its index for a moment.
  await expect(() => git(workspace, 'commit', '--allow-empty', '-m', 'Newer')).toPass()
  // A refresh can join a read that started before the commit.
  await expect(async () => {
    await sections[0].getByRole('button', { name: 'Refresh branch status', exact: true }).click()
    await expect(sections[0].getByText(/^Pushed /)).toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 15_000 })
})

test('a failed push keeps its reason after a restart and can be tried again', async () => {
  test.setTimeout(90_000)
  const { repository, bare, commit, workspace } = await acceptedWork('Failed push')
  await writePrePushHook(repository, 'sleep 3; exit 1')
  await pushAndCloseDialog((await branchViews()).main)
  const branch = git(workspace, 'branch', '--show-current')
  const expectFailure = async (): Promise<void> => {
    const { main, sidebar } = await branchViews()
    for (const view of [main, sidebar]) {
      await expect(
        view.getByText('Saved on this computer, not pushed', { exact: true })
      ).toBeVisible({ timeout: 15_000 })
      await expect(view).toContainText('Push did not complete.')
      await expect(view.getByText('Branch not published', { exact: true })).toBeVisible({
        timeout: 15_000
      })
    }
  }
  await expectFailure()
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'push-failed.png') })

  await closeApp()
  await launchApp()
  await installFakeGitHub(app!, { ...emptyGitHub, bare })
  await expectFailure()
  await writePrePushHook(repository, 'exit 0')
  const { main, sidebar } = await branchViews()
  await main.getByRole('button', { name: 'Try again', exact: true }).click()
  for (const view of [main, sidebar])
    await expect(view).toContainText('Pushed 1 commit to octocat/repo', { timeout: 15_000 })
  expect(git(bare, 'rev-parse', `refs/heads/${branch}`)).toBe(commit)
  expect(await pushedCommits()).toEqual([commit])
})

/** Plans and implements the only Work Item, whose tab is open, until its changes can be accepted. */
async function implementWithPlan(): Promise<void> {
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
  const plan = implementationPlanSections
    .map((heading) => `## ${heading}\n\n1. Add the example.`)
    .join('\n\n')
  // The message box would reformat the headings of the plan.
  await page.evaluate(async (prompt) => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const projectId = state.projects[0].id
    const list = await window.api.conversations.request({ action: 'list', projectId })
    if (!list.ok) throw new Error(list.error)
    const conversationId = list.conversations[0].id
    const sent = await window.api.conversations.request({ action: 'send', conversationId, prompt })
    if (!sent.ok) throw new Error(sent.error)
  }, `PLAN_RESPONSE:${plan}`)
  await page.getByRole('button', { name: 'Accept implementation plan', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeVisible()
}

test('starting and accepting work pushes nothing until a pull request is created', async () => {
  test.setTimeout(90_000)
  // The fake Codex lists files for its estimate but reads none, so the repository has none.
  const repository = await createRepository()
  const bare = connectGitHubRemote(repository, 'octocat/repo', ['main', 'dev'])
  for (const message of ['First private commit', 'Second private commit'])
    git(repository, 'commit', '--allow-empty', '-m', message)
  const pushed = join(userData, 'pushed')
  await writePrePushHook(repository, `: > "${pushed.replaceAll('\\', '/')}"`)
  await installFakeGitHub(app!, { ...emptyGitHub, bare })
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 1000))
  await createWorkItem('Private work', repository)
  await bindRepository()
  await implementWithPlan()

  await page.getByRole('tab', { name: 'Private work', exact: true }).first().click()
  const { main, sidebar } = await branchViews()
  for (const view of [main, sidebar])
    await expect(view.getByLabel('Branch status', { exact: true })).not.toHaveText(
      'Checking publication...'
    )
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/started-work.png') })
  for (const view of [main, sidebar])
    await expect(view).toContainText('This branch exists only on this computer.')
  const expectNothingPushed = async (): Promise<void> => {
    expect(git(bare, 'for-each-ref', '--format=%(refname:short)').split('\n')).toEqual([
      'dev',
      'main'
    ])
    await expect(access(pushed)).rejects.toThrow()
  }
  await expectNothingPushed()

  await page.getByRole('tab', { name: 'Private work - Implementation', exact: true }).click()
  await page.getByRole('button', { name: 'Accept implementation', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start review', exact: true })
    .getByRole('button', { name: 'Accept and review', exact: true })
    .click()
  await page.getByRole('tab', { name: 'Private work', exact: true }).first().click()
  await main.scrollIntoViewIfNeeded()
  const create = main.getByRole('button', { name: 'Open PR without review', exact: true })
  await expect(async () => {
    await main.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
    await expect(create).toBeEnabled({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await expectNothingPushed()

  await create.click()
  await page.getByRole('button', { name: 'Continue without review', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
  await dialog
    .getByRole('button', { name: 'Push changes and create pull request', exact: true })
    .click()
  await expect(main).toContainText('#42', { timeout: 15_000 })
  const { commit, branch } = await acceptedCommit()
  expect(git(bare, 'rev-parse', `refs/heads/${branch}`)).toBe(commit)
  expect((await readFakeGitHub()).pullRequests).toHaveLength(1)
})

test('a new pull request pushes an accepted branch that is not on GitHub yet', async () => {
  test.setTimeout(60_000)
  const { bare, commit, workspace } = await acceptedWork('Unpublished pull request')
  const { sidebar } = await branchViews()
  await expect(sidebar).toContainText('This branch exists only on this computer.')
  await sidebar.getByRole('button', { name: 'Link existing pull request', exact: true }).click()
  await page.getByRole('button', { name: 'Create a new PR for this task', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Create Pull Request', exact: true })
    .getByRole('button', { name: 'Push changes and create pull request', exact: true })
    .click()
  await expect(sidebar).toContainText('#42', { timeout: 15_000 })
  const branch = git(workspace, 'branch', '--show-current')
  expect(git(bare, 'rev-parse', `refs/heads/${branch}`)).toBe(commit)
  expect((await readFakeGitHub()).pullRequests).toHaveLength(1)
})

test('GitHub hidden task views stop background requests and visible views poll at most twice a minute', async () => {
  await app!.evaluate(({ ipcMain, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1600, 1000)
    const counts = { branchStatus: 0, workItem: 0 }
    ;(globalThis as unknown as { pollingCounts: typeof counts }).pollingCounts = counts
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      if (request.action === 'branchStatus') {
        counts.branchStatus++
        return {
          ok: true,
          publication: {
            ahead: 0,
            behind: 0,
            acceptedCommit: null,
            latestVersion: null,
            stagedOnly: false,
            changedFiles: 0,
            state: 'published',
            branch: 'cubit/polling',
            localCommit: 'a'.repeat(40),
            remoteCommit: 'a'.repeat(40)
          }
        }
      }
      if (request.action === 'syncWorkItem') {
        counts.workItem++
        return { ok: true, connected: false, branch: 'cubit/polling', pullRequest: null }
      }
      return { ok: false, error: 'Unexpected fixture command' }
    })
  })
  await page.clock.install()
  await createWorkItem('Polling visibility')
  const publication = page.getByRole('main').getByRole('region', {
    name: 'Work Item GitHub',
    exact: true
  })
  await expect(publication.getByText('Up to date on GitHub', { exact: true })).toBeVisible()
  const counts = (): Promise<{ branchStatus: number; workItem: number }> =>
    app!.evaluate(() => ({
      ...(globalThis as unknown as { pollingCounts: { branchStatus: number; workItem: number } })
        .pollingCounts
    }))
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await expect(publication).toBeHidden()
  await hiddenViewsStop()
  const hidden = await counts()
  await page.clock.runFor(120000)
  expect(await counts()).toEqual(hidden)
  await page.getByRole('tab', { name: 'Polling visibility', exact: true }).click()
  await expect(publication.getByText('Up to date on GitHub', { exact: true })).toBeVisible()
  await expect.poll(async () => (await counts()).branchStatus).toBeGreaterThan(hidden.branchStatus)
  const visible = await counts()
  await page.clock.runFor(60000)
  await expect.poll(async () => (await counts()).branchStatus).toBeGreaterThan(visible.branchStatus)
  expect((await counts()).branchStatus - visible.branchStatus).toBeLessThanOrEqual(2)
})

async function saveGitHubPreference(settings: Locator): Promise<void> {
  const save = settings.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await expect(save).toBeDisabled()
  await expect(save).not.toHaveAttribute('data-loading')
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
}

test('GitHub pull request target preference defaults to Project and persists source selection', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Default pull request target')
  const target = settings.getByRole('combobox', {
    name: 'Default pull request target',
    exact: true
  })
  await expect(target).toHaveValue('Project default branch')
  await target.click()
  await page.getByRole('option', { name: 'Work Item source branch', exact: true }).click()
  await saveGitHubPreference(settings)
  expect(
    await page.evaluate(
      async () =>
        (await window.api.settings.request({ action: 'state' })).settings[
          'github.pullRequestTarget'
        ]
    )
  ).toBe('work-item-source')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Default pull request target')
  await expect(target).toHaveValue('Work Item source branch')
})

test('GitHub settings explain missing and signed-out CLI setup without application configuration', async () => {
  await app!.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', () => ({ ok: true, cliStatus: 'missing', account: null }))
  })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('tab', { name: 'Integrations', exact: true }).click()
  await expect(settings.getByRole('textbox', { name: 'GitHub App client ID' })).toHaveCount(0)
  await expect(
    settings.getByRole('link', { name: 'Install GitHub CLI', exact: true })
  ).toHaveAttribute('href', 'https://cli.github.com/')
  await app!.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', () => ({
      ok: true,
      cliStatus: 'signed-out',
      account: null
    }))
  })
  await settings.getByRole('button', { name: 'Refresh GitHub connection', exact: true }).click()
  await expect(
    settings.getByText('gh auth login --hostname github.com', { exact: true })
  ).toBeVisible()
  await expect(settings.getByText('gh auth setup-git', { exact: true })).toBeVisible()
  await expect(settings.getByRole('button', { name: 'Connect GitHub', exact: true })).toHaveCount(0)
  await app!.evaluate(({ ipcMain }, sessionId) => {
    let connected = false
    let open = false
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', () => ({
      ok: true,
      cliStatus: connected ? 'connected' : 'signed-out',
      account: connected
        ? { id: 1, login: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1' }
        : null
    }))
    ipcMain.removeHandler('terminal:request')
    ipcMain.handle('terminal:request', (event, request: TerminalRequest) => {
      if (request.action === 'githubSignIn') {
        if (open) return { ok: false, error: 'Previous sign-in was not cancelled.' }
        open = true
        return {
          ok: true,
          sessionId,
          workingDirectory: 'C:/Users/octocat',
          shell: { id: 'github', name: 'GitHub sign-in' }
        }
      }
      if (request.action === 'close') open = false
      if (request.action === 'attach')
        event.sender.send('terminal:event', {
          sessionId,
          data: 'Approve access in your browser, then press Enter',
          finished: false
        })
      if (request.action === 'input') {
        connected = true
        event.sender.send('terminal:event', { sessionId, data: 'Signed in', finished: true })
      }
      return { ok: true }
    })
  }, randomUUID())
  await settings.getByRole('button', { name: 'Sign in to GitHub', exact: true }).click()
  const signIn = page.getByRole('dialog', { name: 'Sign in to GitHub', exact: true })
  await expect(signIn.getByText('If the browser does not open', { exact: false })).toBeVisible()
  await expect(signIn.locator('.xterm-screen')).toContainText('Approve access in your browser')
  await signIn.getByRole('button', { name: 'Close GitHub sign-in', exact: true }).click()
  await settings.getByRole('button', { name: 'Sign in to GitHub', exact: true }).click()
  await expect(signIn.locator('.xterm-screen')).toContainText('Approve access in your browser')
  await signIn.locator('textarea').press('Enter')
  await expect(settings.getByText('@octocat', { exact: true })).toBeVisible()
  await expect(signIn).toHaveCount(0)
})

test('open pull requests list GitHub requirements and optional checks separately without blocking manual merge', async () => {
  await app!.evaluate(({ ipcMain }) => {
    const pr: GitHubPullRequest = {
      number: 42,
      title: 'Requirements display',
      body: 'Pull request description follows the GitHub checks.',
      url: 'https://github.com/octocat/repo/pull/42',
      state: 'open',
      draft: false,
      headBranch: 'cubit/requirements',
      baseBranch: 'dev',
      headCommit: 'a'.repeat(40),
      mergeState: 'blocked',
      autoMerge: false,
      syncedAt: new Date().toISOString()
    }
    const fixture: { pr: GitHubPullRequest; requirements: GitHubPullRequestRequirements } = {
      pr,
      requirements: {
        status: 'available',
        required: [
          { name: 'ci/types', result: 'passed', url: null },
          {
            name: 'ci/build',
            result: 'running',
            url: 'https://github.com/octocat/repo/runs/1'
          }
        ],
        optional: [
          { name: 'ci/format', result: 'passed', url: null },
          {
            name: 'ci/lint',
            result: 'failed',
            url: 'https://github.com/octocat/repo/runs/2'
          }
        ],
        approvals: { missing: 1, changesRequested: false },
        conflicts: false,
        checksUrl: 'https://github.com/octocat/repo/pull/42/checks'
      }
    }
    ;(globalThis as unknown as { requirementsFixture: typeof fixture }).requirementsFixture =
      fixture
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'syncWorkItem':
          return {
            ok: true,
            connected: true,
            branch: pr.headBranch,
            pullRequest: pr,
            ...(pr.state === 'open'
              ? {
                  merge: {
                    methods: ['squash'],
                    autoMergeAllowed: true,
                    defaultMethod: 'squash',
                    reviewedCommit: pr.headCommit
                  },
                  requirements: fixture.requirements
                }
              : {})
          }
        case 'mergePullRequest':
          pr.state = 'merged'
          return { ok: true, pullRequest: pr, message: 'Pull request merged.' }
        default:
          return { ok: false, error: 'Not part of this test.' }
      }
    })
  })
  await createWorkItem('GitHub requirements')
  const workItemSummary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(
    workItemSummary.getByRole('group', { name: 'Required checks', exact: true })
  ).toHaveCount(0)
  await workItemSummary.getByRole('button', { name: 'Open details', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const summary = panel.getByRole('region', { name: 'Work Item GitHub', exact: true })
  const required = summary.getByRole('group', { name: 'Required checks', exact: true })
  const optional = summary.getByRole('group', { name: 'Optional checks', exact: true })
  await expect(summary).toContainText('1 approval missing')
  await expect(required.locator('summary')).toContainText('1 running')
  await expect(optional.locator('summary')).toContainText('1 failed')
  await expect(required).toHaveJSProperty('open', false)
  await expect(optional).toHaveJSProperty('open', false)
  await expect(required.getByRole('link', { name: 'ci/build', exact: true })).not.toBeVisible()
  await expect(
    required.getByRole('img', { name: '1 passed, 1 running, 0 failed', exact: true })
  ).toBeVisible()
  await expect(
    optional.getByRole('img', { name: '1 passed, 0 running, 1 failed', exact: true })
  ).toBeVisible()
  const header = await summary
    .getByRole('heading', { name: 'Requirements display (#42)', exact: true })
    .boundingBox()
  const requirements = await summary
    .getByRole('region', { name: 'GitHub requirements', exact: true })
    .boundingBox()
  const description = await summary
    .getByText('Pull request description follows the GitHub checks.', { exact: true })
    .boundingBox()
  expect(header!.y + header!.height).toBeLessThan(requirements!.y)
  expect(requirements!.y + requirements!.height).toBeLessThan(description!.y)
  await panel.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-checks-collapsed.png')
  })
  await required.locator('summary').click()
  await optional.locator('summary').click()
  await expect(required.getByRole('link', { name: 'ci/build', exact: true })).toBeVisible()
  await required.getByRole('img', { name: 'Running', exact: true }).hover()
  await expect(page.getByRole('tooltip')).toHaveText('Running')
  await page.mouse.move(0, 0)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await required.locator('summary').focus()
  await page.keyboard.press('Tab')
  await expect(required.getByRole('img', { name: 'Passed', exact: true })).toBeFocused()
  await expect(page.getByRole('tooltip')).toHaveText('Passed')
  await required.getByRole('img', { name: 'Passed', exact: true }).blur()
  await page.mouse.move(0, 0)
  await expect(required).not.toContainText('ci/lint')
  await expect(optional).toContainText('ci/lint')
  await expect(optional).not.toContainText('ci/build')
  const allChecks = summary.getByRole('link', { name: 'View all checks', exact: true })
  await expect(allChecks).toHaveAttribute('href', 'https://github.com/octocat/repo/pull/42/checks')
  const optionalBox = await optional.boundingBox()
  const allChecksBox = await allChecks.boundingBox()
  expect(allChecksBox!.y).toBeGreaterThanOrEqual(optionalBox!.y + optionalBox!.height)
  const checkLink = required.getByRole('link', { name: 'ci/build', exact: true })
  const checkNameBox = await checkLink.locator('span').boundingBox()
  const externalIconBox = await checkLink.locator('svg').boundingBox()
  const statusBox = await required.getByRole('img', { name: 'Running', exact: true }).boundingBox()
  const textCenter = checkNameBox!.y + checkNameBox!.height / 2
  expect(
    Math.abs(externalIconBox!.y + externalIconBox!.height / 2 - textCenter)
  ).toBeLessThanOrEqual(1)
  expect(Math.abs(statusBox!.y + statusBox!.height / 2 - textCenter)).toBeLessThanOrEqual(1)
  await panel.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-checks-expanded.png')
  })

  await app!.evaluate(() => {
    const fixture = (
      globalThis as unknown as {
        requirementsFixture: {
          pr: GitHubPullRequest
          requirements: GitHubPullRequestRequirements
        }
      }
    ).requirementsFixture
    fixture.requirements = { status: 'unavailable' }
  })
  await summary.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(summary).toContainText('GitHub has not said what is missing')
  await expect(summary.getByRole('link', { name: 'View on GitHub', exact: true })).toHaveAttribute(
    'href',
    'https://github.com/octocat/repo/pull/42'
  )

  await app!.evaluate(() => {
    const fixture = (
      globalThis as unknown as {
        requirementsFixture: {
          pr: GitHubPullRequest
          requirements: GitHubPullRequestRequirements
        }
      }
    ).requirementsFixture
    fixture.pr.mergeState = 'unstable'
    fixture.requirements = {
      status: 'available',
      required: [],
      optional: [
        { name: 'ci/lint', result: 'failed', url: 'https://github.com/octocat/repo/runs/2' },
        { name: 'ci/perf', result: 'running', url: 'https://github.com/octocat/repo/runs/3' }
      ],
      approvals: { missing: 0, changesRequested: false },
      conflicts: false,
      checksUrl: 'https://github.com/octocat/repo/pull/42/checks'
    }
  })
  await summary.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(required).toHaveCount(0)
  await expect(optional.locator('summary')).toContainText('1 running, 1 failed')
  await expect(summary.getByRole('button', { name: 'Squash and merge', exact: true })).toBeEnabled()

  await app!.evaluate(() => {
    const fixture = (
      globalThis as unknown as {
        requirementsFixture: {
          pr: GitHubPullRequest
          requirements: GitHubPullRequestRequirements
        }
      }
    ).requirementsFixture
    fixture.pr.mergeState = 'clean'
    fixture.requirements = {
      status: 'available',
      required: [{ name: 'ci/build', result: 'passed', url: null }],
      optional: [{ name: 'ci/lint', result: 'passed', url: null }],
      approvals: { missing: 0, changesRequested: false },
      conflicts: false,
      checksUrl: null
    }
  })
  await summary.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(required.locator('summary')).toContainText('All passed')
  await expect(optional.locator('summary')).toContainText('All passed')
  await expect(summary).toContainText('All GitHub requirements satisfied')
  await expect(summary.getByRole('button', { name: 'Squash and merge', exact: true })).toBeEnabled()
})

test('the latest unaccepted Saved Version and later file edits appear separately from commits', async () => {
  const repository = await createRepository({ 'README.md': 'Initial\n' })
  await createWorkItem('Saved work', repository)
  await closeApp()
  const cwd = await prepareWorkspace()
  await writeFiles(cwd, { 'README.md': 'Saved\n' })
  git(cwd, 'commit', '-am', 'Save example')
  const version = createWorkItemTimelineEntry({
    type: 'version_saved',
    description: 'Save example',
    payload: {
      number: 3,
      commit: git(cwd, 'rev-parse', 'HEAD'),
      message: 'Save example',
      runId: randomUUID(),
      conversationId: randomUUID(),
      turnId: randomUUID(),
      files: ['README.md'],
      savedAt: new Date().toISOString(),
      trigger: 'user'
    }
  })
  const saved = await new PersistenceService(userData).update(({ workItems: [item], ...rest }) => ({
    ok: true,
    value: { ...rest, workItems: [{ ...item, timeline: [...item.timeline, version] }] }
  }))
  if (!saved.ok) throw new Error(saved.error.message)
  await launchApp()
  const { main, sidebar } = await branchViews()
  for (const view of [main, sidebar])
    await expect(view).toContainText('Version 3 is not accepted yet')
  await writeFiles(cwd, { 'README.md': 'Later edit\n' })
  await sidebar.getByRole('button', { name: 'Refresh branch status' }).click()
  for (const view of [main, sidebar])
    await expect(view).toContainText('1 file changed since the last saved version')
})
