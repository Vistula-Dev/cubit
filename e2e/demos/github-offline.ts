import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { implementationPlanSections } from '../../src/shared/workItems/implementationPlan'
import { app, page, userData } from '../support/app'
import { changeFakeGitHub, installFakeGitHub } from '../support/fakeGitHub'
import { connectGitHubRemote, createRepository } from '../support/repository'
import { createWorkItem } from '../support/steps'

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
  await expect(page.getByRole('button', { name: 'Choose delivery', exact: true })).toBeEnabled({
    timeout: 30_000
  })
}

/** Show the most recent pull request while GitHub is unavailable. */
export async function openDemo(): Promise<void> {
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
    // Node's own warnings from the fake `gh` would otherwise bury the reason GitHub gives.
    process.env.NODE_NO_WARNINGS = '1'
    BrowserWindow.getAllWindows()[0].setSize(1500, 950)
  })
  await createWorkItem('Add an example', repository)
  await reachReview()
  const workspace = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const bound = await window.api.integrations.github.request({
      action: 'bind',
      projectId: state.projects[0].id,
      remote: 'origin',
      baseBranch: 'main',
      mergeMethod: 'squash',
      autoMerge: false,
      pushTimeoutMinutes: 2
    })
    if (!bound.ok) throw new Error(bound.error)
    return state.workItems[0].workspace!
  })
  await changeFakeGitHub((state) =>
    state.pullRequests.push({
      node_id: 'PR_node42',
      number: 42,
      title: 'Add an example',
      body: 'Include an example in the documentation.',
      html_url: 'https://github.com/octocat/repo/pull/42',
      state: 'open',
      draft: false,
      merged_at: null,
      head: { ref: workspace.branch, sha: workspace.baseCommit, repo: { id: 5 } },
      base: { ref: 'main', repo: { id: 5 } }
    })
  )
  await page.getByRole('tab', { name: 'Add an example', exact: true }).first().click()
  const summary = page.getByRole('main').getByRole('region', { name: 'Work Item GitHub' })
  await summary.scrollIntoViewIfNeeded()
  const refresh = summary.getByRole('button', { name: 'Refresh PR status' })
  await refresh.click()
  await expect(summary).toContainText('#42 - Add an example', { timeout: 15000 })
  await summary.getByRole('button', { name: 'Open details' }).click()
  await changeFakeGitHub((state) => (state.repository.name = 'unreachable'))
  await refresh.click()
  await expect(summary).toContainText('Showing the state from')
  await expect(summary).toContainText('#42 - Add an example')
  await changeFakeGitHub((state) => (state.repository.name = 'repo'))
}
