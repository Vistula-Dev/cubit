import { promptTasks } from '../src/main/conversations/prompts/promptTasks'
import { planningConversation } from '../tests/support/planningConversation'
import type { ConversationModelTarget } from '../src/shared/modelTargets'
import { implementationPlanSections } from '../src/shared/workItems/implementationPlan'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { createWorkItemTimelineEntry } from '../src/shared/workItems/workItemTimeline'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import type {
  Conversation,
  ConversationRecord,
  ConversationMessage,
  ConversationTurnRecord
} from '../src/shared/conversations'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { createRepository, git } from './support/repository'
import { createAndOpenProject, createIdea, createProject, createWorkItem } from './support/steps'

async function expectTabIcon(name: string): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true })
  await expect(tab.locator('svg')).toHaveCount(1)
}

const planTarget = { providerId: 'codex', modelId: 'fake-model', effort: 'low' } as const
const planContent = implementationPlanSections
  .map(
    (heading) =>
      `## ${heading}\n\n${heading === 'Implementation steps' ? '1. Implement and verify the scoped change.\n'.repeat(40) : `Concrete ${heading} details.`}`
  )
  .join('\n\n')

/** Opens the planning Conversation of a Work Item, saved with this estimate and these Turns. */
async function restorePlanning(
  turns: Array<Pick<ConversationTurnRecord, 'status' | 'error' | 'implementationPlan'>>
): Promise<string> {
  const repository = await createRepository()
  await createWorkItem('Planning sidebar', repository)
  await expectTabIcon('E2E project')
  await expectTabIcon('Planning sidebar')
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].assistanceMode
    })
    .toBe(true)
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const [workItem] = document.workItems
  const conversation = planningConversation(workItem)
  document.conversations = [conversation]
  const requestedAt = new Date(Date.now() - 2000).toISOString()
  const now = new Date().toISOString()
  const message = (role: ConversationMessage['role'], content: string): ConversationMessage => ({
    id: randomUUID(),
    role,
    content,
    createdAt: now
  })
  workItem.timeline.push(
    createWorkItemTimelineEntry(
      {
        type: 'planning_requested',
        description: 'Planning requested.',
        payload: { estimateTarget: planTarget, planningTarget: planTarget }
      },
      requestedAt
    ),
    createWorkItemTimelineEntry({
      type: 'planning_started',
      description: 'Planning started.',
      payload: {
        difficulty: 'easy',
        rationale: 'Scoped repository change.',
        modelCategory: 'balanced',
        reasoningEffort: 'low',
        uncertainty: 'low',
        missingContext: 'Ask about layout.',
        executionLimits: { wallClockMinutes: 30 }
      }
    }),
    createWorkItemTimelineEntry({
      type: 'implementation_plan_accepted',
      description: 'Previous plan accepted.',
      payload: {
        content: `${planContent}\nPrevious version.`,
        proposalId: randomUUID(),
        version: 1
      }
    })
  )
  conversation.turns = turns.map((turn) => ({
    id: randomUUID(),
    messages: [
      message('user', 'Refine this plan.'),
      ...(turn.implementationPlan ? [message('assistant', 'Implementation plan created.')] : [])
    ],
    activities: [],
    promptOrigin: 'user',
    attachmentNames: [],
    attachmentMimeTypes: [],
    createdAt: now,
    updatedAt: now,
    runId: null,
    ...turn
  }))
  const latest = conversation.turns.at(-1)
  conversation.selectedTurnId = latest?.id ?? null
  conversation.status = latest?.status ?? 'idle'
  conversation.target = planTarget
  document.projects[0].checks = [
    {
      id: randomUUID(),
      name: 'Review output',
      script: `node -e "console.log('review-check-output')"`
    },
    {
      id: randomUUID(),
      name: 'Review failure',
      script: `node -e "console.error('review-check-error'); process.exit(1)"`
    }
  ]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Planning sidebar' }).click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await expectTabIcon('Planning sidebar')
  return conversation.id
}

const proposedTurn = {
  status: 'completed',
  error: null,
  implementationPlan: planContent
} as const

const planActions = (): Locator =>
  page.getByRole('group', { name: 'Implementation plan actions', exact: true })
const implementationTab = (): Locator =>
  page.getByRole('tab', { name: 'Planning sidebar - Implementation', exact: true })

async function sendPlanResponse(conversationId: string, content: string): Promise<void> {
  const sent = await page.evaluate(
    (request) => window.api.conversations.request({ action: 'send', ...request }),
    { conversationId, prompt: `PLAN_RESPONSE:${content}` }
  )
  expect(sent.ok).toBe(true)
}

async function readConversation(
  purpose: ConversationRecord['purpose']
): Promise<Conversation | undefined> {
  return page.evaluate(async (purpose) => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const reply = await window.api.conversations.request({
      action: 'list',
      projectId: state.projects[0].id
    })
    if (!reply.ok) throw new Error(reply.error)
    const summary = reply.conversations.find((conversation) => conversation.purpose === purpose)
    if (!summary) return undefined
    const detail = await window.api.conversations.request({
      action: 'read',
      conversationId: summary.id
    })
    if (!detail.ok) throw new Error(detail.error)
    return detail.conversation ?? undefined
  }, purpose)
}

test('planning proposals, estimate details and saved versions share the conversation sidebar', async () => {
  test.setTimeout(45_000)
  const conversationId = await restorePlanning([
    proposedTurn,
    {
      status: 'interrupted',
      error: null
    }
  ])
  const retry = page.getByRole('button', { name: 'Retry planning', exact: true })
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  const estimateWidget = page.getByRole('region', { name: 'Difficulty estimate', exact: true })
  // Messages give up height so the controls never need to scroll.
  const composer = page.getByRole('region', { name: 'Message composer', exact: true })
  expect(
    await composer.evaluate((element) => element.scrollHeight - element.clientHeight)
  ).toBeLessThanOrEqual(0)
  await expect(estimateWidget.getByText('Difficulty', { exact: true })).toBeVisible()
  await expect(estimateWidget.getByText('Scoped repository change.', { exact: true })).toBeHidden()
  await estimateWidget.locator('summary').click()
  await expect(estimateWidget.getByText('Scoped repository change.', { exact: true })).toBeVisible()
  await expect(planActions().getByRole('button')).toHaveCount(2)
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Scope', exact: true })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Open implementation plan', exact: true }).click()
  const supporting = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const viewer = supporting.getByLabel('Implementation plan viewer', { exact: true })
  await expect(viewer.getByText('Proposal', { exact: true })).toBeVisible()
  await sendPlanResponse(conversationId, `${planContent}\n\nRegenerated implementation details.`)
  await expect(
    viewer.getByText('Regenerated implementation details.', { exact: true })
  ).toBeVisible()
  const listSpacing = await viewer.locator('ol').evaluate((list) => {
    const style = getComputedStyle(list)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    context.font = style.font
    return {
      padding: parseFloat(style.paddingInlineStart),
      markerWidth: context.measureText(`${list.children.length}. `).width
    }
  })
  expect(listSpacing.padding).toBeGreaterThanOrEqual(listSpacing.markerWidth)
  const accept = viewer.getByRole('button', { name: 'Accept implementation plan', exact: true })
  await expect(accept).toBeInViewport()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'planning-proposal.png')
  })
  await accept.click()
  const implementationModal = page.getByRole('dialog', {
    name: 'Start implementation',
    exact: true
  })
  await expect(implementationModal).toBeVisible()
  await implementationModal.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(viewer.getByText('Proposal', { exact: true })).toBeVisible()
  // Keep the automatic version save running while the test closes the app.
  await writeFile(join(userData, 'slow-commit-message'), '')
  await accept.click()
  await implementationModal
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationModal).toHaveCount(0)
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expectTabIcon('Planning sidebar - Implementation')
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await expect(viewer.getByText('Version 2', { exact: true })).toBeVisible()
  await expect(
    viewer.getByRole('button', { name: 'Accept implementation plan', exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Open implementation plan', exact: true })
  ).toHaveCount(0)
  await supporting.getByRole('tab', { name: 'Implementation plans', exact: true }).click()
  const plans = supporting.getByRole('region', { name: 'Implementation plans', exact: true })
  await expect(plans.getByRole('button')).toHaveCount(2)
  await expect(plans.getByRole('button').first()).toContainText('Version 2')
  await expect(plans.getByRole('button').last()).toContainText('Version 1')
  await plans.getByRole('button').last().click()
  await expect(supporting.getByText('Version 1', { exact: true })).toBeVisible()
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(state.ok && state.workItems[0].implementationRuns).toHaveLength(1)
  // The app asks before it quits during a Run.
  await expect
    .poll(async () => (await readConversation('implementation'))!.status)
    .toBe('completed')
  await expect
    .poll(() =>
      readFile(join(userData, 'commit-message-started')).then(
        () => true,
        () => false
      )
    )
    .toBe(true)
  await closeApp()
  await launchApp()
  const restored = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(
    restored.ok && restored.workItems[0].timeline.filter(({ type }) => type === 'version_saved')
  ).toHaveLength(1)
})

test('an accepted plan is implemented, reviewed with its checks and corrected in the same Conversations', async () => {
  test.setTimeout(60_000)
  const conversationId = await restorePlanning([proposedTurn])
  const reviewFinished = (turns: number): Promise<void> =>
    expect
      .poll(async () => {
        const review = await readConversation('review')
        return review?.status === 'completed' && review.turns.length
      })
      .toBe(turns)
  await planActions()
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeVisible()
  const viewChanges = page.getByRole('button', { name: 'View all changes', exact: true })
  await expect(viewChanges).toBeEnabled()
  const counts = (): Promise<{ status: number; diff: number; providers: number }> =>
    page.evaluate(async () => {
      const reply = await window.api.performance.request({ action: 'snapshot' })
      if (!reply.ok) throw new Error(reply.error)
      const { counters } = reply.snapshot.main
      return {
        status: counters['ipc.request.conversations:request.implementationStatus'] ?? 0,
        diff: counters['ipc.request.conversations:request.implementationChanges'] ?? 0,
        providers: counters['ipc.request.providers:request.state'] ?? 0
      }
    })
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await expect(viewChanges).toBeHidden()
  const hidden = await counts()
  expect(hidden.status).toBeGreaterThan(0)
  expect(hidden.diff).toBe(0)
  await page.waitForTimeout(3300)
  expect(await counts()).toEqual(hidden)
  await implementationTab().click()
  await expect.poll(async () => (await counts()).status).toBeGreaterThan(hidden.status)
  expect((await counts()).diff).toBe(0)
  await viewChanges.click()
  await expect.poll(async () => (await counts()).diff).toBe(1)
  await expect(page.getByRole('tab', { name: 'Worktree changes', exact: true })).toBeVisible()
  const permissions = page.getByRole('combobox', { name: 'Permission level', exact: true })
  await permissions.click()
  await expect(page.getByRole('option', { name: 'Restricted', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Accept implementation', exact: true }).click()
  const reviewModal = page.getByRole('dialog', { name: 'Start review', exact: true })
  await expect(reviewModal).toBeVisible()
  await reviewModal.getByRole('button', { name: 'Accept and review', exact: true }).click()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].implementationRuns.at(-1)?.status
    })
    .toBe('completed')
  await expect(
    page.getByRole('tab', { name: 'Planning sidebar - Review', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  const sidebarConversations = page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('region', { name: 'Conversations', exact: true })
  for (const [title, purpose, color] of [
    ['Planning sidebar', 'planning', 'rgb(161, 98, 7)'],
    ['Planning sidebar - Implementation', 'implementation', 'rgb(29, 78, 216)'],
    ['Planning sidebar - Review', 'review', 'rgb(126, 34, 206)']
  ] as const) {
    const marker = sidebarConversations
      .locator('[data-sidebar-row]')
      .filter({ has: page.getByText(title, { exact: true }) })
      .getByRole('img', { name: `Conversation purpose: ${purpose}`, exact: true })
    await expect(marker.locator('span')).toHaveCSS('background-color', color)
    await expect(page.getByRole('tab', { name: title, exact: true }).locator('svg')).toHaveCSS(
      'color',
      color
    )
  }
  await expect(page.getByRole('button', { name: 'Automated checks', exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Choose delivery', exact: true }).click()
  await page
    .getByRole('radiogroup', { name: 'Delivery' })
    .getByRole('radio', { name: /Merge locally/ })
    .check()
  await page.getByRole('tab', { name: 'Planning sidebar - Review', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Merge into .+…$/ })).toBeEnabled()
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const result = await window.api.projects.request({
      action: 'edit',
      projectId: state.projects[0].id,
      delivery: 'github',
      base: { delivery: 'local' }
    })
    if (!result.ok) throw new Error(result.error)
  })
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('MENU_WAIT')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByText('The last response was stopped.', { exact: false })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Set up pull requests', exact: true })
  ).toBeDisabled()
  await page
    .getByRole('region', { name: 'Resume summary' })
    .getByRole('button', { name: 'Re-run review' })
    .click()
  await reviewFinished(3)
  await page.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Project GitHub connection' })).toBeVisible()
  await page
    .getByRole('radiogroup', { name: 'Delivery' })
    .getByRole('radio', { name: /Merge locally/ })
    .check()
  await page.getByRole('tab', { name: 'Planning sidebar - Review', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Model Target', exact: true })).toBeDisabled()
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Continue the review conversation')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await reviewFinished(4)
  await expect(page.getByRole('button', { name: /^Merge into .+…$/ })).toBeEnabled()
  const checksWidget = page.getByRole('button', { name: 'Automated checks', exact: false })
  await expect(checksWidget).toContainText('1 successful')
  await expect(checksWidget).toContainText('1 failed')
  await expect(checksWidget.locator('.mantine-Loader-root')).toHaveCount(0)
  await checksWidget.click()
  await page.getByRole('button', { name: /Review output/ }).click()
  await expect(page.getByText('review-check-output', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Review failure/ }).click()
  await expect(page.getByText('review-check-error', { exact: true })).toBeVisible()
  await checksWidget.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'review-conversation.png')
  })
  const updateReview = async (prompt: string, count: number): Promise<void> => {
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(prompt)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await reviewFinished(count)
  }
  await updateReview('No implementation changes remain', 5)
  await expect(page.getByRole('button', { name: 'Request changes…', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Request changes…', exact: true }).click()
  const changeModal = page.getByRole('dialog', { name: 'Request changes', exact: true })
  await expect(changeModal.getByText('Automated check failed: Review failure.')).toBeVisible()
  const changeDraft = changeModal.getByRole('textbox', { name: 'Change request', exact: true })
  await expect(changeDraft).toHaveValue('')
  await changeModal.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(changeModal).toHaveCount(0)

  await updateReview('Reopen the selected finding', 6)
  await page.getByRole('button', { name: 'Request changes…', exact: true }).click()
  await expect(changeDraft).toHaveValue('')
  await changeModal.getByRole('button', { name: 'Draft from findings', exact: true }).click()
  await expect(changeDraft).toHaveValue(
    'Drafted from review findings: fix the timezone conversion.'
  )
  expect((await readConversation('implementation'))!.turns).toHaveLength(1)
  await changeDraft.fill('Post-review selected corrections: address only the selected finding.')
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'review-change-prompt.png')
  })
  await changeModal.getByRole('button', { name: 'Send to Implementation', exact: true }).click()
  await expect(changeModal).toHaveCount(0)
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect
    .poll(async () => (await readConversation('implementation'))!.turns.at(-1))
    .toMatchObject({
      status: 'completed',
      prompt: 'Post-review selected corrections: address only the selected finding.'
    })
  expect((await readConversation('implementation'))!.turns).toHaveLength(2)
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await sendPlanResponse(conversationId, `${planContent}\n\nFollow-up changes.`)
  const followUpAccept = planActions().getByRole('button', {
    name: 'Accept implementation plan',
    exact: true
  })
  await expect(followUpAccept).toBeEnabled()
  await followUpAccept.click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect(implementationTab()).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: 'Start implementation', exact: true })).toHaveCount(
    0
  )
  await expect
    .poll(async () => (await readConversation('implementation'))!.turns.at(-1)?.status)
    .toBe('completed')
})

test('goes back to a saved version with its messages and returns to the later one', async () => {
  test.setTimeout(90_000)
  await restorePlanning([proposedTurn])
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await planActions()
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  const savedVersions = (): Promise<number> =>
    page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      return state.workItems[0].timeline.filter(({ type }) => type === 'version_saved').length
    })
  await expect.poll(savedVersions, { timeout: 20_000 }).toBe(1)
  const secondPrompt = `${promptTasks.implementation} with a startup banner.`
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(secondPrompt)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const goBack = page.getByRole('button', { name: 'Go back to version 1…', exact: true })
  await expect.poll(savedVersions, { timeout: 20_000 }).toBe(2)

  const { cwd } = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const context = await window.api.conversations.request({
      action: 'gitContext',
      projectId: state.projects[0].id,
      workItemId: state.workItems[0].id
    })
    if (!context.ok) throw new Error(context.error)
    return { cwd: context.gitContext.worktree }
  })
  await writeFile(join(cwd, 'startup.ts'), 'edited by hand')

  await expect(goBack).toBeEnabled()
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'saved-versions.png')
  })
  await goBack.click()
  const dialog = page.getByRole('dialog', { name: 'Go back to version 1', exact: true })
  await expect(dialog.getByRole('list', { name: 'Files that change' })).toContainText(
    'startup.ts (with your unsaved edits)'
  )
  await expect(
    dialog.getByRole('list', { name: 'Messages that move to Earlier attempt' })
  ).toContainText('with a startup banner.')
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'go-back-dialog.png')
  })
  await dialog.getByRole('button', { name: 'Go back', exact: true }).click()
  // Own edits are saved under a generated commit message first.
  await expect(dialog).toHaveCount(0, { timeout: 20_000 })
  await expect(page.getByText(/^Version 4, saved .*, restores version 1$/)).toBeVisible()
  await expect(readFile(join(cwd, 'startup.ts'))).rejects.toThrow()
  expect((await readConversation('implementation'))!.turns).toHaveLength(1)

  await page.getByText('Earlier attempt', { exact: true }).click()
  const returnToLater = page.getByRole('button', { name: 'Return to version 3…', exact: true })
  await expect(returnToLater).toBeEnabled()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'earlier-attempt.png')
  })
  await returnToLater.click()
  const returning = page.getByRole('dialog', { name: 'Return to version 3', exact: true })
  await returning.getByRole('button', { name: 'Return', exact: true }).click()
  await expect(returning).toHaveCount(0, { timeout: 20_000 })
  await expect(page.getByText('Earlier attempt', { exact: true })).toHaveCount(0)
  expect(await readFile(join(cwd, 'startup.ts'), 'utf8')).toBe('edited by hand')
  expect((await readConversation('implementation'))!.turns).toHaveLength(2)
})

test('one line says how many files are ready to accept, or why accepting is not possible', async () => {
  test.setTimeout(60_000)
  await restorePlanning([proposedTurn])
  await planActions()
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  const accept = page.getByRole('button', { name: 'Accept implementation', exact: true })
  await expect(accept).toBeEnabled({ timeout: 15_000 })
  const worktree = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const reply = await window.api.conversations.request({
      action: 'gitContext',
      projectId: state.projects[0].id,
      workItemId: state.workItems[0].id
    })
    if (!reply.ok) throw new Error(reply.error)
    return reply.gitContext.worktree
  })
  const status = page.getByRole('status').filter({ hasText: /accept|changes/i })
  await expect(status).toHaveText('1 file ready to accept')
  // The finished Turn is saved as a version first.
  await expect.poll(() => git(worktree, '--no-optional-locks', 'status', '--porcelain')).toBe('')
  const recorded = git(worktree, 'branch', '--show-current')
  git(worktree, 'switch', '-c', 'experiment')
  const switchBack = page.getByRole('button', { name: `Switch back to ${recorded}`, exact: true })
  await expect(switchBack).toBeEnabled()
  await expect(status).toHaveText(
    `Changes unavailable: The worktree is on experiment instead of ${recorded}.`
  )
  await expect(accept).toBeDisabled()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'change-status.png')
  })
  await writeFile(join(worktree, 'unsaved.txt'), 'unsaved')
  await expect(status).toContainText('Commit or move 1 changed file on experiment first.')
  await expect(switchBack).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Check again', exact: true })).toBeEnabled()
  await rm(join(worktree, 'unsaved.txt'))
  await switchBack.click()
  await expect(status).toHaveText('1 file ready to accept')
  await expect(accept).toBeEnabled()
  expect(git(worktree, 'branch', '--show-current')).toBe(recorded)

  // A failed Turn can be continued although the changes cannot be accepted.
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('FAIL_TURN')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const resume = page.getByRole('button', { name: 'Resume', exact: true })
  await expect(resume).toBeEnabled({ timeout: 15_000 })
  await expect(messages().getByRole('button', { name: 'Try again' })).toHaveCount(0)
  git(worktree, 'switch', 'experiment')
  await expect(status).toContainText('Changes unavailable')
  await expect(resume).toBeEnabled()
  // Without a branch it cannot, until the worktree is back on one.
  git(worktree, 'switch', recorded)
  await expect(status).toHaveText('1 file ready to accept')
  git(worktree, 'switch', '--detach')
  await expect(status).toContainText('not on a branch')
  await expect(resume).toBeVisible()
  await expect(resume).toBeDisabled()
  git(worktree, 'switch', recorded)
  await page.getByRole('button', { name: 'Check again', exact: true }).click()
  await expect(status).toHaveText('1 file ready to accept')
  await expect(resume).toBeEnabled()
})

test('method restart appears when planning is blocked by a changed skill', async () => {
  const repository = join(userData, 'method-repository')
  await mkdir(repository)
  execFileSync('git', ['init', '--initial-branch=main', repository])
  await createWorkItem('Method recovery', repository)
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].assistanceMode
    })
    .toBe(true)
  const path = join(userData, 'persistence', 'app-state.json')
  await closeApp()
  const document = JSON.parse(await readFile(path, 'utf8'))
  document.conversations = [planningConversation(document.workItems[0])]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Method recovery' }).click()
  await expect(page.getByRole('button', { name: 'Restart with current skills' })).toHaveCount(0)
  await closeApp()
  const target: ConversationModelTarget = {
    providerId: 'codex',
    modelId: 'fake-model',
    effort: 'low'
  }
  document.workItems[0].timeline.push(
    createWorkItemTimelineEntry({
      type: 'planning_requested',
      description: 'Planning requested.',
      payload: { estimateTarget: target, planningTarget: target }
    }),
    createWorkItemTimelineEntry({
      type: 'planning_failed',
      description: 'Planning could not complete.',
      payload: {
        message: 'Selected skill planning changed. Review the method and start a new attempt.',
        methodError: true
      }
    })
  )
  document.conversations[0].target = target
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Method recovery' }).click()
  await expect(page.getByRole('button', { name: 'Restart with current skills' })).toBeVisible()
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'method-restart.png') })
})

test('a failed difficulty estimate can be retried with the same or with other models', async () => {
  await createWorkItem('Estimate recovery', await createRepository())
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const [workItem] = document.workItems
  workItem.assistanceMode = true
  workItem.timeline.push(
    createWorkItemTimelineEntry({
      type: 'planning_requested',
      description: 'Planning requested.',
      payload: { estimateTarget: planTarget, planningTarget: planTarget }
    }),
    createWorkItemTimelineEntry({
      type: 'planning_failed',
      description: 'Planning could not complete.',
      payload: { message: 'The estimate failed.' }
    })
  )
  document.conversations = [{ ...planningConversation(workItem), target: planTarget }]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Estimate recovery' }).click()
  const requests = (): Promise<unknown[]> =>
    page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) return []
      return state.workItems[0].timeline.flatMap((entry) =>
        entry.type === 'planning_requested' ? [entry.payload] : []
      )
    })
  const sameModels = { estimateTarget: planTarget, planningTarget: planTarget }

  // The fake Codex does not answer estimates, so the retry fails as well.
  await page.getByRole('button', { name: 'Retry difficulty estimate', exact: true }).click()
  await expect.poll(requests).toEqual([sameModels, sameModels])

  await page.getByRole('button', { name: 'Retry with another model', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Start planning', exact: true })
  await modal.getByRole('combobox', { name: 'Model Target', exact: true }).first().click()
  await page.getByRole('option', { name: 'Text Only' }).click()
  await modal.getByRole('combobox', { name: 'Reasoning effort' }).click()
  await page.getByRole('option', { name: 'High', exact: true }).click()
  await modal.getByRole('button', { name: 'Start planning', exact: true }).click()
  await expect(modal).toHaveCount(0)
  await expect.poll(requests).toEqual([
    sameModels,
    sameModels,
    {
      estimateTarget: { providerId: 'codex', modelId: 'text-model', effort: null },
      planningTarget: { ...planTarget, effort: 'high' }
    }
  ])
  // Closing the app during an estimate asks first.
  await expect(
    page.getByRole('button', { name: 'Retry difficulty estimate', exact: true })
  ).toBeVisible()
})

test('switching to an unowned branch and deleting a Conversation ask first', async () => {
  const repository = join(userData, 'repository')
  await mkdir(repository)
  execFileSync('git', ['init', '--initial-branch=main', repository])
  execFileSync('git', ['config', 'user.name', 'E2E'], { cwd: repository })
  execFileSync('git', ['config', 'user.email', 'e2e@example.com'], { cwd: repository })
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Initial commit'], { cwd: repository })
  execFileSync('git', ['branch', 'other'], { cwd: repository })
  // Without this commit the branch would contain all of main and count as owned.
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Only on main'], { cwd: repository })
  const currentBranch = (): string =>
    execFileSync('git', ['branch', '--show-current'], { cwd: repository, encoding: 'utf8' }).trim()
  await createProject(repository)
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)

  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: 'Allow all', exact: true }).click()
  await page.getByRole('combobox', { name: 'Branch', exact: true }).click()
  await page.getByRole('option', { name: 'other', exact: true }).click()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('Work on the other branch')
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await send.click()
  const confirmation = page.getByRole('dialog', { name: 'Switch branch', exact: true })
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(confirmation).toHaveCount(0)
  await expect(message).toHaveText('Work on the other branch')
  expect(currentBranch()).toBe('main')
  await send.click()
  await confirmation.getByRole('button', { name: 'Switch and send', exact: true }).click()
  await expect(message).toHaveText('')
  await expect.poll(currentBranch).toBe('other')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  const projectConversationRow = page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('region', { name: 'Conversations', exact: true })
    .locator('[data-sidebar-row]')
    .filter({ hasText: 'Work on the other branch' })
  await expect(
    projectConversationRow.getByRole('img', { name: /Conversation purpose:/ })
  ).toHaveCount(0)
  await expect(
    page.getByRole('tab', { name: 'Work on the other branch', exact: true }).locator('svg')
  ).toHaveCSS('color', 'rgb(184, 184, 192)')
  const manage = page
    .getByRole('region', { name: 'Conversations', exact: true })
    .getByRole('button', { name: /^Manage / })
  await expect(manage).toHaveCount(1)
  const deletion = page.getByRole('dialog', { name: 'Delete Conversation', exact: true })
  await manage.click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(deletion).toHaveCount(0)
  await expect(manage).toHaveCount(1)
  await manage.click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await deletion.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(manage).toHaveCount(0)
})

const conversationAlerts = (): Locator => page.getByRole('main').getByRole('alert')
const composerAlert = (): Locator => page.locator('.conversation-composer').getByRole('alert')

/** Makes Git fail in the test repository until the returned function repairs it. */
async function breakRepository(): Promise<() => Promise<void>> {
  const head = join(userData, 'repository', '.git', 'HEAD')
  await rename(head, `${head}-moved`)
  return () => rename(`${head}-moved`, head)
}

test('a failed Turn shows its error on the Turn and a failed send shows it below the composer', async () => {
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await message.fill('Hello')
  await send.click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(page.getByText('The agent is not streaming.', { exact: true })).toBeAttached()

  await message.fill('FAIL_START')
  await send.click()
  await expect(send).toBeEnabled()
  await expect(conversationAlerts()).toHaveCount(1)
  await expect(composerAlert()).toHaveCount(0)
  await expect(message).toHaveText('FAIL_START')
  await expect(messages().getByRole('button', { name: 'Try again' })).toHaveCount(0)

  await message.fill('FAIL_TURN')
  await send.click()
  await expect(conversationAlerts()).toHaveCount(2)
  await expect(composerAlert()).toHaveCount(0)

  const repair = await breakRepository()
  await message.fill('Try again')
  await send.click()
  await expect(composerAlert()).toHaveCount(1)
  await expect(conversationAlerts()).toHaveCount(3)
  await expect(message).toHaveText('Try again')

  await repair()
  await send.click()
  await expect(message).toHaveText('')
  await expect(composerAlert()).toHaveCount(0)
  await expect(conversationAlerts()).toHaveCount(2)
})

test('a first message can be stopped while it starts, and a retry continues the same Conversation', async () => {
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const conversations = (): Promise<number> =>
    page.evaluate(async () => {
      const reply = await window.api.conversations.request({ action: 'list' })
      return reply.ok ? reply.conversations.length : -1
    })
  const before = await conversations()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await message.fill('SLOW_START 3000 THEN_FAIL')
  await send.click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(conversationAlerts()).toHaveCount(1)
  await expect(message).toHaveText('SLOW_START 3000 THEN_FAIL')
  expect(await conversations()).toBe(before + 1)

  await message.fill('Hello')
  await send.click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  expect(await conversations()).toBe(before + 1)
})

async function sendWithPermission(prompt: string, permission: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: permission, exact: true }).click()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(prompt)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

const messages = (): Locator =>
  page.getByRole('region', { name: 'Conversation messages', exact: true })

test('a stopped Turn says how long it worked and that its file changes remain', async () => {
  await createAndOpenProject(await createRepository())
  await restoreProjectConversation(page)
  await sendWithPermission('CHANGE_AND_WAIT', 'Allow all')
  await expect(messages().getByText('Partial answer', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()

  await expect(messages().getByText(/^Stopped after \d+min \d+s$/)).toBeVisible()
  await expect(
    messages().getByText('File changes made before stopping remain.', { exact: true })
  ).toBeVisible()
  await expect(messages().getByRole('button', { name: 'Open diff', exact: true })).toBeVisible()
  await expect(messages().getByText('Partial answer', { exact: true })).toBeVisible()
  await expect(messages().getByText(/^Worked for/)).toHaveCount(0)
})

test('an open request expires when Cubit quits or ends unexpectedly', async () => {
  await createAndOpenProject(await createRepository())
  await restoreProjectConversation(page)
  const allow = (): Locator => page.getByRole('button', { name: 'Allow once', exact: true })
  await sendWithPermission('PERMISSION_STREAM', 'Always ask')
  await expect(allow()).toBeVisible()
  await closeApp()
  await launchApp()
  const quit = messages().getByText('Stopped when you quit', { exact: true })
  await expect(quit).toBeVisible()
  await expect(allow()).toHaveCount(0)
  await quit.click()
  await expect(messages().getByText('expired', { exact: true })).toBeVisible()

  await sendWithPermission('PERMISSION_STREAM', 'Always ask')
  await expect(allow()).toBeVisible()
  const closed = app!.waitForEvent('close')
  // The process that Playwright started can be a shell around the app.
  process.kill(await app!.evaluate(() => process.pid), 'SIGKILL')
  await closed
  await launchApp()
  await expect(
    messages().getByText('Interrupted because Cubit ended unexpectedly', { exact: true })
  ).toBeVisible()
  await expect(allow()).toHaveCount(0)
  await messages().getByRole('button', { name: 'Open Changes', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
})

test('a failed stage action shows its error below the composer', async () => {
  test.setTimeout(45_000)
  const conversationId = await restorePlanning([proposedTurn])
  const accept = planActions().getByRole('button', {
    name: 'Accept implementation plan',
    exact: true
  })
  await accept.click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect
    .poll(async () => (await readConversation('implementation'))!.status)
    .toBe('completed')
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await sendPlanResponse(conversationId, `${planContent}\n\nFollow-up changes.`)
  await expect(accept).toBeEnabled()
  const repair = await breakRepository()
  await accept.click()
  await expect(composerAlert()).toHaveCount(1)
  await expect(conversationAlerts()).toHaveCount(1)
  await repair()
})

test('a stage button that starts a Turn clears the error below the composer', async () => {
  await restorePlanning([proposedTurn, { status: 'interrupted', error: null }])
  await page.locator('input[type="file"]').setInputFiles(
    Array.from({ length: 9 }, (_, index) => ({
      name: `note-${index}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('note')
    }))
  )
  await expect(composerAlert()).toHaveText('Attach at most 8 files.')
  await expect(conversationAlerts()).toHaveCount(1)

  await page.getByRole('button', { name: 'Retry planning', exact: true }).click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(conversationAlerts()).toHaveCount(0)
})

test('an unavailable provider shows one error until a Turn starts', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  const { statuses, defaultTarget } = await page.evaluate(() =>
    window.api.providers.request({ action: 'state' })
  )
  const state = { statuses, defaultTarget }
  await app!.evaluate(({ ipcMain }, state) => {
    ipcMain.removeHandler('providers:request')
    ipcMain.handle('providers:request', (_event, request: { action: string }) =>
      request.action === 'refresh'
        ? { ok: false, error: 'Provider unavailable.', ...state }
        : { ok: true, ...state }
    )
  }, state)
  await restoreProjectConversation(page)
  await expect(composerAlert()).toHaveText('Provider unavailable.')
  await expect(conversationAlerts()).toHaveCount(1)
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(conversationAlerts()).toHaveCount(0)
})

const agentStatus = (text: string): Locator => page.getByRole('status').getByText(text)
const sentMessage = (text: string): Locator =>
  page
    .getByRole('region', { name: 'Conversation messages' })
    .getByRole('paragraph')
    .getByText(text, { exact: true })

test('a sent message leaves the composer at once and shows that the agent is starting', async () => {
  test.setTimeout(60_000)
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('SLOW_START 13000')
  await message.press('Enter')
  await expect(sentMessage('SLOW_START 13000')).toHaveCount(1)
  await expect(message).toHaveText('')
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(agentStatus('The agent is starting.')).toBeAttached()
  await message.fill('Next message')
  await expect(
    page.getByText('Still starting. This can take a while.', { exact: true })
  ).toBeVisible({ timeout: 13_000 })
  await expect(page.getByText(/^0min 1\ds$/)).toBeVisible()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible({
    timeout: 15_000
  })
  await expect(page.getByText(/^(Starting agent|Still starting)/)).toHaveCount(0)
  await expect(sentMessage('SLOW_START 13000')).toHaveCount(1)
  await expect(message).toHaveText('Next message')
  await expect(agentStatus('The agent is not streaming.')).toBeAttached()

  // The Turn of an existing Conversation arrives while the agent is still starting.
  await message.fill('SLOW_START 3000')
  await message.press('Enter')
  await expect(message).toHaveText('')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
  await expect(page.getByText('Retained response', { exact: true })).toHaveCount(2)
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
})

test('a message that could not be sent returns to the composer before newer text', async () => {
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const attachment = page.locator('.conversation-composer').getByText('note.txt')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('note')
  })
  await expect(attachment).toBeVisible()

  const repair = await breakRepository()
  await message.fill('Before the Turn')
  await message.press('Enter')
  await expect(composerAlert()).toHaveCount(1)
  await expect(message).toHaveText('Before the Turn')
  await expect(attachment).toBeVisible()
  await expect(sentMessage('Before the Turn')).toHaveCount(0)
  await repair()

  // The attached file paths end the prompt, so this start fails only without them.
  await page.getByRole('button', { name: 'Remove note.txt', exact: true }).click()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: Buffer.from('image')
  })
  const image = page.locator('.conversation-composer').getByText('pixel.png')
  await expect(image).toBeVisible()
  await message.fill('SLOW_START 3000 THEN_FAIL')
  await message.press('Enter')
  await expect(message).toHaveText('')
  await expect(image).toHaveCount(0)
  await message.pressSequentially('Newer text')
  await expect(conversationAlerts()).toHaveCount(1, { timeout: 10_000 })
  await expect(composerAlert()).toHaveCount(0)
  await expect(message.locator('p')).toHaveText(['SLOW_START 3000 THEN_FAIL', 'Newer text'])
  await expect(image).toBeVisible()
  await message.pressSequentially(' continues')
  await expect(message.locator('p')).toHaveText([
    'SLOW_START 3000 THEN_FAIL',
    'Newer text continues'
  ])
})

test('Resume after Stop shows what carries over and continues the same Implementation Run', async () => {
  test.setTimeout(60_000)
  await restorePlanning([proposedTurn])
  await planActions()
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect
    .poll(async () => (await readConversation('implementation'))?.status)
    .toBe('completed')

  const implementationPanel = page.getByRole('tabpanel', {
    name: 'Planning sidebar - Implementation',
    exact: true
  })
  await implementationPanel.locator('input[type="file"]').setInputFiles({
    name: 'spec.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Attached specification notes')
  })
  const message = implementationPanel.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('MENU_WAIT')
  await implementationPanel.getByRole('button', { name: 'Send', exact: true }).click()
  const stop = implementationPanel.getByRole('button', { name: 'Stop', exact: true })
  await expect(stop).toBeVisible()
  await stop.click()

  const summary = implementationPanel.getByRole('region', { name: 'Resume summary', exact: true })
  await expect(summary).toBeVisible()
  await expect(summary).toContainText('Fake Model')
  await expect(summary).toContainText('Default (no skills)')
  await expect(summary).toContainText('cubit/planning-sidebar')
  await expect(summary).toContainText('spec.txt')
  await expect(summary).toContainText('Allow all')
  await expect(summary).toContainText('90 minutes')
  for (const [text, explanation] of [
    ['2 prior turns', 'Keeps 2 prior turns in this Run.'],
    ['Changes kept', 'Files changed so far are kept.'],
    ['spec.txt', 'Attached files are not sent again.'],
    ['No active approvals', 'Allow for Run']
  ]) {
    await summary.getByText(text, { exact: true }).hover()
    await expect(page.getByRole('tooltip').filter({ hasText: explanation })).toBeVisible()
  }

  // Showing the summary starts nothing and changes nothing.
  const beforeResume = await readConversation('implementation')
  expect(beforeResume!.turns).toHaveLength(2)
  const originalRunId = beforeResume!.implementationRun!.id

  const resume = summary.getByRole('button', { name: 'Resume', exact: true })
  await expect(resume).toBeEnabled()
  await resume.click()
  await expect
    .poll(async () => {
      const impl = await readConversation('implementation')
      return impl?.status === 'completed' ? impl.turns.length : 0
    })
    .toBe(3)
  const resumed = await readConversation('implementation')
  expect(resumed!.turns[2].runId).toBe(originalRunId)
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(state.ok && state.workItems[0].implementationRuns).toHaveLength(1)
})

test('an Idea discussion shows that the agent is starting', async () => {
  await createIdea('Check slow starts', 'Slow idea')
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('SLOW_START 3000')
  await message.press('Enter')
  await expect(message).toHaveText('')
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(sentMessage('Retained response')).toBeVisible({ timeout: 10_000 })
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
})

test('Send replaces Stop while active, Stop shortcut keeps text, and queued messages hold on Stop and resume in order', async () => {
  test.setTimeout(60_000)
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const stopButton = page.getByRole('button', { name: 'Stop', exact: true })
  const sendButton = page.getByRole('button', { name: 'Send', exact: true })
  const queueSection = page.getByRole('region', { name: 'Queued messages', exact: true })

  // Start a Turn that stays active until stopped; focus stays in composer.
  await message.fill('MENU_WAIT')
  await message.press('Enter')
  await expect(stopButton).toBeVisible()
  await expect(message).toBeFocused()

  // Typing replaces Stop with Send; Stop shortcut stops the Turn while keeping text unsent.
  await message.fill('Keep this draft')
  await expect(sendButton).toBeVisible()
  await expect(stopButton).toHaveCount(0)
  const stopKey = process.platform === 'darwin' ? 'Control+Escape' : 'Alt+Backspace'
  await page.keyboard.press(stopKey)
  await expect(stopButton).toHaveCount(0)
  await expect(message).toHaveText('Keep this draft')
  await expect(sentMessage('Keep this draft')).toHaveCount(0)
  await expect(queueSection).toHaveCount(0)

  // Start another active Turn and queue two messages.
  await message.fill('MENU_WAIT')
  await message.press('Enter')
  await expect(stopButton).toBeVisible()
  await expect(message).toBeFocused()

  await message.fill('Queued first')
  await expect(sendButton).toBeVisible()
  await message.press('ControlOrMeta+Shift+Enter')
  await expect(message).toHaveText('')
  await expect(message).toBeFocused()
  await expect(queueSection.getByText('Queued first', { exact: true })).toBeVisible()

  await message.fill('Queued second')
  await message.press('ControlOrMeta+Shift+Enter')
  await expect(queueSection.getByRole('listitem')).toHaveCount(2)
  await expect(stopButton).toBeVisible()

  // Click waits for the swap guard to re-enable Stop, then holds both queued messages.
  await stopButton.click()
  const resumeButton = queueSection.getByRole('button', { name: 'Resume queue', exact: true })
  await expect(resumeButton).toBeVisible()
  await expect(queueSection.getByRole('listitem')).toHaveCount(2)
  await expect(sentMessage('Queued first')).toHaveCount(0)
  await expect(sentMessage('Queued second')).toHaveCount(0)

  // Resume runs both queued messages in order, once each.
  await resumeButton.click()
  await expect(queueSection).toHaveCount(0, { timeout: 15_000 })
  await expect(sentMessage('Queued first')).toHaveCount(1, { timeout: 15_000 })
  await expect(sentMessage('Queued second')).toHaveCount(1, { timeout: 15_000 })
  await expect(page.getByText('Retained response', { exact: true })).toHaveCount(2, {
    timeout: 15_000
  })
})

test('a message steers the running Turn, and is queued with the reason if the provider refuses', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 1000))
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const stopButton = page.getByRole('button', { name: 'Stop', exact: true })
  const queueSection = page.getByRole('region', { name: 'Queued messages', exact: true })

  await message.fill('MENU_WAIT')
  await message.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible()
  await message.fill('Use local time')
  await page.getByRole('button', { name: 'Send', exact: true }).hover()
  await expect(
    page.getByRole('tooltip', { name: 'Steer the agent (Enter) · Queue (' })
  ).toBeVisible()
  await message.press('Enter')
  await expect(sentMessage('Use local time')).toHaveCount(1)
  await expect(page.getByText('Sent while the agent worked')).toBeVisible()
  await expect(page.getByText('Steered response')).toBeVisible()
  await expect(queueSection).toHaveCount(0)
  await expect(stopButton).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/steer-turn-after.png') })

  await stopButton.click()
  await expect(stopButton).toHaveCount(0)
  await message.fill('MENU_WAIT NO_STEER')
  await message.press('Enter')
  await expect(stopButton).toBeVisible()
  await message.fill('Refused message')
  await message.press('Enter')
  await expect(
    queueSection.getByText('Queued. Codex cannot take messages while it works.', { exact: true })
  ).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/steer-refused-after.png') })
})

test('change request draft survives a restart, supports stopping drafting, and explains no-changes state', async () => {
  test.setTimeout(60_000)
  await restorePlanning([{ status: 'completed', error: null, implementationPlan: planContent }])
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const [project] = state.projects
    const updated = await window.api.projects.request({
      action: 'edit',
      projectId: project.id,
      checks: project.checks.filter((check) => check.name !== 'Review failure'),
      base: { checks: project.checks }
    })
    if (!updated.ok) throw new Error(updated.error)
  })
  const readConversation = (purpose: Conversation['purpose']): Promise<Conversation | null> =>
    page.evaluate(async (wanted) => {
      const list = await window.api.conversations.request({ action: 'list' })
      if (!list.ok) return null
      const summary = list.conversations.find((item) => item.purpose === wanted)
      if (!summary) return null
      const reply = await window.api.conversations.request({
        action: 'read',
        conversationId: summary.id
      })
      return reply.ok ? reply.conversation : null
    }, purpose)
  const reviewFinished = async (turns: number): Promise<void> => {
    await expect
      .poll(
        async () => {
          const review = await readConversation('review')
          return review?.turns.length === turns && review.turns.at(-1)?.status
        },
        { timeout: 15_000 }
      )
      .toBe('completed')
  }
  const generateCount = (): Promise<number> =>
    page.evaluate(async () => {
      const reply = await window.api.performance.request({ action: 'snapshot' })
      if (!reply.ok) throw new Error(reply.error)
      return (
        reply.snapshot.main.counters['ipc.request.conversations:request.generateReviewChanges'] ?? 0
      )
    })

  await page
    .getByRole('group', { name: 'Implementation plan actions', exact: true })
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Accept implementation', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Start review', exact: true })
    .getByRole('button', { name: 'Accept and review', exact: true })
    .click()
  await reviewFinished(1)

  const updateReview = async (prompt: string, count: number): Promise<void> => {
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(prompt)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await reviewFinished(count)
  }

  // No changes needed with clean checks keeps Request changes disabled in the menu with its reason.
  await updateReview('No implementation changes remain', 2)
  await expect(page.getByRole('button', { name: 'Request changes…', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Review options', exact: true }).click()
  const disabledMenuItem = page.getByRole('menuitem', { name: /Request changes…/ })
  await expect(disabledMenuItem).toBeDisabled()
  await expect(disabledMenuItem).toContainText('Reviewer found no required changes')
  await page.keyboard.press('Escape')

  // Changes needed shows Request changes… beside the finish action; opening and closing sends nothing.
  await updateReview('Please fix the time zone handling', 3)
  const requestChangesButton = (): Locator =>
    page.getByRole('button', { name: 'Request changes…', exact: true })
  const dialog = (): Locator => page.getByRole('dialog', { name: 'Request changes', exact: true })
  const editor = (): Locator =>
    dialog().getByRole('textbox', { name: 'Change request', exact: true })

  await expect(requestChangesButton()).toBeVisible()
  await requestChangesButton().click()
  await expect(dialog().getByText(/Fake Model/)).toBeVisible()
  await expect(
    dialog().getByText(
      'Sends to Implementation, same model, can edit this worktree. Review starts again after you accept the new changes.'
    )
  ).toBeVisible()
  await dialog().getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog()).toHaveCount(0)
  expect(await generateCount()).toBe(0)

  // Draft from findings, edit to "Use the system time zone.", close, restart Cubit, and verify it returns.
  await requestChangesButton().click()
  await dialog().getByRole('button', { name: 'Draft from findings', exact: true }).click()
  await expect(editor()).toHaveValue('Drafted from review findings: fix the timezone conversion.')
  await editor().fill('Use the system time zone.')
  await dialog().getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText('Draft request', { exact: true })).toBeVisible()

  await closeApp()
  await launchApp()
  await page.getByRole('tab', { name: 'Planning sidebar - Review', exact: true }).click()
  await expect(page.getByText('Draft request', { exact: true })).toBeVisible()
  await requestChangesButton().click()
  await expect(editor()).toHaveValue('Use the system time zone.')
  expect((await readConversation('implementation'))!.turns).toHaveLength(1)

  // Drafting with existing text asks before overwriting: Replace / Add below.
  await dialog().getByRole('button', { name: 'Draft from findings', exact: true }).click()
  await expect(dialog().getByRole('button', { name: 'Replace', exact: true })).toBeVisible()
  await expect(dialog().getByRole('button', { name: 'Add below', exact: true })).toBeVisible()
  await expect(editor()).toHaveValue('Use the system time zone.')
  await dialog().getByRole('button', { name: 'Dismiss', exact: true }).click()
  await dialog().getByRole('button', { name: 'Close', exact: true }).click()

  // Slow drafting can survive closing and reopening, and Stop drafting ends the Turn without changing text.
  await updateReview('SLOW_CHANGE_DRAFT', 4)
  await requestChangesButton().click()
  await dialog().getByRole('button', { name: 'Draft from findings', exact: true }).click()
  await expect(dialog().getByRole('button', { name: 'Stop drafting', exact: true })).toBeVisible()
  await expect(editor()).toBeEnabled()
  await dialog().getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog()).toHaveCount(0)
  await requestChangesButton().click()
  await expect(dialog().getByRole('button', { name: 'Stop drafting', exact: true })).toBeVisible()
  await dialog().getByRole('button', { name: 'Stop drafting', exact: true }).click()
  await expect(
    dialog().getByRole('button', { name: 'Draft from findings', exact: true })
  ).toBeVisible()
  await expect(editor()).toHaveValue('Use the system time zone.')
  expect((await readConversation('implementation'))!.turns).toHaveLength(1)
})

test('an archived Conversation can be restored by Undo, found again and continued', async () => {
  test.setTimeout(60_000)
  await restorePlanning([proposedTurn])
  const section = (): Locator => page.getByRole('region', { name: 'Conversations', exact: true })
  const row = (): Locator =>
    section().locator('[data-sidebar-row]').filter({ hasText: 'Planning sidebar' })
  const openMenu = async (): Promise<void> => {
    await row().hover()
    await section().getByRole('button', { name: 'Manage Planning sidebar', exact: true }).click()
  }
  const archive = (): Locator => page.getByRole('menuitem', { name: /^Archive/ })

  await openMenu()
  await archive().click()
  await expect(row()).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(row()).toHaveCount(1)
  await openMenu()
  await archive().click()
  await expect(row()).toHaveCount(0)

  await closeApp()
  await launchApp()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(message).toBeVisible()
  await expect(row()).toHaveCount(0)
  await section().getByRole('button', { name: 'Filter conversations', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Archived', exact: true }).click()
  await expect(row()).toHaveCount(1)
  await openMenu()
  await expect(page.getByRole('menuitem', { name: 'Restore', exact: true })).toBeVisible()
  await expect(archive()).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page
    .getByRole('button', { name: /Planning sidebar/ })
    .last()
    .click()
  await page.getByRole('button', { name: 'Open planning conversation', exact: true }).click()
  await expect(message).toBeVisible()

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+P' : 'Control+P')
  const search = page.getByRole('dialog', { name: 'Search', exact: true })
  await search.getByRole('textbox').fill('Refine this plan.')
  const result = search.getByRole('option', { name: /Refine this plan/ })
  await expect(result.getByText('Archived', { exact: true })).toBeVisible()
  await result.press('Enter')
  await expect(search).toHaveCount(0)

  await message.fill('MENU_WAIT')
  await message.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await expect(row()).toHaveCount(0)
  await section().getByRole('button', { name: 'Clear filter', exact: true }).click()
  await expect(row()).toHaveCount(1)
  await openMenu()
  await expect(archive()).toBeDisabled()
  await expect(archive()).toContainText('An agent is working in this Conversation.')
})

test('a Planning Conversation shows Read-only with a focusable tooltip and never prompts to switch branches', async () => {
  test.setTimeout(45_000)
  const conversationId = await restorePlanning([proposedTurn])
  const repository = join(userData, 'repository')
  execFileSync('git', ['branch', 'other'], { cwd: repository })
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Only on main'], { cwd: repository })
  const currentBranch = (): string =>
    execFileSync('git', ['branch', '--show-current'], { cwd: repository, encoding: 'utf8' }).trim()

  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Permission level', exact: true })).toHaveCount(0)
  const readOnly = page.getByText('Read-only', { exact: true })
  await expect(readOnly).toBeVisible()
  const tooltip = 'Planning never changes files. Implementation starts after you accept a plan.'
  await readOnly.locator('..').focus()
  await expect(page.getByText(tooltip, { exact: true })).toBeVisible()

  await page.getByRole('combobox', { name: 'Branch', exact: true }).click()
  await page.getByRole('option', { name: 'other', exact: true }).click()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('Check the other branch read-only')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Switch branch', exact: true })).toHaveCount(0)
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  expect(currentBranch()).toBe('main')
  const saved = await page.evaluate(
    (id) => window.api.conversations.request({ action: 'read', conversationId: id }),
    conversationId
  )
  expect(saved.ok && saved.conversation?.turns.at(-1)?.permission).toBe('restricted')
})

test('access level syncs across windows and governs Implementation Resume without closing open requests', async () => {
  test.setTimeout(60_000)
  await restorePlanning([proposedTurn])
  await planActions()
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  const implementationModal = page.getByRole('dialog', {
    name: 'Start implementation',
    exact: true
  })
  await implementationModal
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationModal).toHaveCount(0, { timeout: 15_000 })
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect
    .poll(async () => (await readConversation('implementation'))?.status)
    .toBe('completed')

  // Open the same Implementation Conversation in a second window.
  await implementationTab().click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const second = await opened
  await second.waitForLoadState('domcontentloaded')
  await expect(
    second.getByRole('combobox', { name: 'Permission level', exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page
    .locator('[data-sidebar-row]')
    .filter({ hasText: 'Planning sidebar - Implementation' })
    .click()

  const firstPermission = page.getByRole('combobox', { name: 'Permission level', exact: true })
  const secondPermission = second.getByRole('combobox', { name: 'Permission level', exact: true })
  await expect(firstPermission).toHaveValue('Allow all')
  await expect(secondPermission).toHaveValue('Allow all')

  // Changing the level in one window updates the other without a reload.
  await firstPermission.click()
  await page.getByRole('option', { name: 'Always ask', exact: true }).click()
  await expect(firstPermission).toHaveValue('Always ask')
  await expect(secondPermission).toHaveValue('Always ask')

  // Let a Turn fail, then press Resume; the first command waits and the second window shows Always ask disabled.
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('FAIL_TURN')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const retry = page.getByRole('button', { name: 'Resume', exact: true })
  await expect(retry).toBeEnabled()
  await expect(page.getByRole('region', { name: 'Resume summary' })).toContainText('Always ask')
  await retry.click()

  const allowOnce = page.getByRole('button', { name: 'Allow once', exact: true })
  await expect(allowOnce).toBeVisible()
  await expect(firstPermission).toHaveValue('Always ask')
  await expect(firstPermission).toBeDisabled()
  await expect(secondPermission).toHaveValue('Always ask')
  await expect(secondPermission).toBeDisabled()

  // Raising the level while a request is open leaves the request open and keeps the running Turn's level shown.
  const impl = await readConversation('implementation')
  await page.evaluate(
    (conversationId) =>
      window.api.conversations.request({
        action: 'selectPermission',
        conversationId,
        permission: 'allowAll'
      }),
    impl!.id
  )
  await expect(allowOnce).toBeVisible()
  await expect(firstPermission).toHaveValue('Always ask')
  await expect(secondPermission).toHaveValue('Always ask')

  await allowOnce.click()
  await expect(page.getByText('Retried with approval', { exact: true })).toBeVisible()
  await expect(firstPermission).toBeEnabled()
  await expect(firstPermission).toHaveValue('Allow all')
  await expect(secondPermission).toBeEnabled()
  await expect(secondPermission).toHaveValue('Allow all')
})
test('retry confirms existing changes and keeps the draft', async () => {
  await createAndOpenProject(await createRepository())
  await restoreProjectConversation(page)
  await sendWithPermission('Add a README and a changelog', 'Allow all')
  await expect(messages().getByText('2 files changed')).toBeVisible()
  const draft = page.getByRole('textbox', { name: 'Message', exact: true })
  await draft.fill('Next question')
  const retry = messages().getByRole('button', { name: 'Try again' })
  await retry.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('This Turn already changed 2 files. They stay as they are.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(messages().locator('[data-turn-id]')).toHaveCount(1)
  await retry.click()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(messages().getByText('Retained response')).toBeVisible()
  await expect(messages().locator('[data-turn-id]')).toHaveCount(2)
  await expect(retry).toHaveCount(0)
  await expect(draft).toHaveText('Next question')
})

test('an Idea discussion can retry a failed Turn', async () => {
  await createIdea('Discuss the design', 'Design')
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('FAIL_TURN')
  await message.press('Enter')
  await messages().getByRole('button', { name: 'Try again' }).click()
  await expect(messages().locator('[data-turn-id]')).toHaveCount(2)
})

test('a writable retry refused at startup can be tried again without losing the draft', async () => {
  await createAndOpenProject(await createRepository())
  await restoreProjectConversation(page)
  await sendWithPermission('FAIL_TURN', 'Allow all')
  const retry = messages().getByRole('button', { name: 'Try again' })
  await expect(retry).toBeEnabled()
  const draft = page.getByRole('textbox', { name: 'Message', exact: true })
  await draft.fill('Next question')
  await writeFile(join(userData, 'refuse-retry'), '')
  await retry.click()
  await expect(messages().getByRole('alert')).toHaveCount(2)
  await expect(retry).toBeEnabled()
  await expect(draft).toHaveText('Next question')
})
