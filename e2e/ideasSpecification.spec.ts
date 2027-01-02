import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import {
  createAndOpenProject,
  createIdea,
  createProject,
  editIdeaSpecification,
  openIdeaSpecification,
  openOutdatedSpecification,
  openRevisionComparison,
  showSpecificationView
} from './support/steps'

async function specificationMenuAction(name: string): Promise<void> {
  await page.getByRole('button', { name: 'Specification actions', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

test('Idea discussion supplies findings, questions, answers, summaries and research without retyping', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Explore task persistence')
  await expect(
    page.getByRole('heading', { name: 'Explore task persistence', exact: true })
  ).toBeVisible()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep task data locally')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await right.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await right.getByRole('button', { name: 'Keep finding', exact: true }).click()
  await right.getByRole('button', { name: 'Adopt decision', exact: true }).click()
  await right.getByRole('tab', { name: 'Idea', exact: true }).click()
  await right.getByRole('button', { name: 'Track question', exact: true }).click()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Use JSON')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await right.locator('summary').filter({ hasText: 'Which format?' }).click()
  await right.getByRole('button', { name: 'Confirm answer', exact: true }).click()
  await expect(right.getByText('Answer: JSON', { exact: true })).toBeVisible()
  await right.getByRole('button', { name: 'Edit answer', exact: true }).click()
  const answerInput = right.getByRole('textbox', { name: 'Human answer', exact: true })
  await expect(answerInput).toHaveValue('JSON')
  await expect(answerInput).toHaveJSProperty('tagName', 'TEXTAREA')
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/question-answer-inline.png')
  })
  await page.keyboard.press('Escape')
  await right.getByRole('button', { name: 'Research this question', exact: true }).hover()
  await expect(
    page.getByRole('tooltip', { name: 'Research this question', exact: true })
  ).toBeVisible()
  await right.getByRole('button', { name: 'Research this question', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Which format?'
  )
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  await expect(right.getByText('Reading discussion…', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit Idea', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit Idea', exact: true })
  await dialog.getByRole('button', { name: 'Use discussion summary', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: 'Idea title', exact: true })).toHaveValue(
    'Action color discovery'
  )
  await expect(dialog.getByRole('textbox', { name: 'Objective', exact: true })).toHaveValue(
    'Use the agreed action color'
  )
  await dialog.getByRole('button', { name: 'Save Idea', exact: true }).click()
  const state = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  if (!state.ok) throw new Error(state.error)
  expect(state.ideas[0]).toMatchObject({
    title: 'Action color discovery',
    questions: [{ answer: 'JSON' }],
    findings: [{ status: 'adopted' }]
  })
})

test('specification saves require changes and reverting edits restores the unchanged state', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Avoid duplicate specifications')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Use indigo')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await openIdeaSpecification()
  const save = page.getByRole('button', { name: 'Save specification draft', exact: true })
  await expect(save).toBeEnabled()
  await save.click()
  await expect(save).toBeDisabled()
  await editIdeaSpecification()
  const problem = page.getByRole('textbox', { name: 'Problem', exact: true })
  await problem.fill('Make the primary action visible')
  await expect(save).toBeEnabled()
  await problem.fill('Avoid duplicate specifications')
  await expect(save).toBeDisabled()
  await page.getByRole('button', { name: 'Add requirement', exact: true }).click()
  await expect(save).toBeEnabled()
  await page.getByRole('button', { name: 'Remove requirement R-002', exact: true }).click()
  await expect(save).toBeDisabled()
  await showSpecificationView('Document')
  await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    await window.api.ideas.request({
      action: 'addQuestion',
      ideaId: state.ideas[0].id,
      text: 'Which icon?',
      blocking: false
    })
  })
  await expect(page.getByRole('button', { name: 'Optional question “Which icon?”' })).toBeVisible()
  await expect(page.getByText('Ready to review', { exact: true })).toBeVisible()
  await expect(save).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Review revision 1', exact: true }).click()
  await expect(save).toBeDisabled()
  await page.evaluate(async () => {
    const reply = await window.api.ideas.request({ action: 'state' })
    if (!reply.ok) throw new Error(reply.error)
    const ideaId = reply.ideas[0].id
    const question = await window.api.ideas.request({
      action: 'addQuestion',
      ideaId,
      text: 'Which shade?',
      blocking: true
    })
    if (!question.ok) throw new Error(question.error)
    const updated = await window.api.ideas.request({ action: 'state' })
    if (!updated.ok) throw new Error(updated.error)
    const answer = await window.api.ideas.request({
      action: 'answer',
      ideaId,
      questionId: updated.ideas[0].questions[1].id,
      answer: '#4338CA'
    })
    if (!answer.ok) throw new Error(answer.error)
  })
  await expect(save).toBeEnabled()
  await save.click()
  await expect(save).toBeDisabled()
  const reply = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  if (!reply.ok) throw new Error(reply.error)
  expect(reply.ideas[0].revisions).toHaveLength(2)
  expect(reply.ideas[0].revisions[0].reviewedAt).not.toBeNull()
  expect(reply.ideas[0].revisions[1].questions[1].answer).toBe('#4338CA')
})

test('an unedited Idea proposal follows new choices in the discussion', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Choose an action color')
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('Compare possible primary colors')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await openIdeaSpecification()
  const specification = page.getByRole('region', { name: 'Idea specification editor' })
  await expect(specification).toContainText('Compare possible primary colors')
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await message.fill('I choose indigo for primary actions')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await openIdeaSpecification()
  await expect(specification).toContainText('I choose indigo for primary actions')
  await editIdeaSpecification()
  const problem = page.getByRole('textbox', { name: 'Problem', exact: true })
  await problem.fill('Keep this manual correction')
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await message.fill('Use indigo for focus indicators too')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await openIdeaSpecification()
  await expect(problem).toHaveValue('Keep this manual correction')
  await expect(specification).toContainText('New discussion is available. Your edits are retained.')
  await specificationMenuAction('Discard edits')
  await expect(problem).toHaveValue('Choose an action color')
  await expect(page.getByRole('textbox', { name: 'Requirement R-003', exact: true })).toHaveValue(
    'Use indigo for focus indicators too'
  )
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await specificationMenuAction('Draft from discussion')
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 1 · Draft'
  )
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await message.fill('Use indigo #4338CA')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await openIdeaSpecification()
  await expect(specification).toContainText('Use indigo #4338CA')
  const saved = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  if (!saved.ok) throw new Error(saved.error)
  expect(saved.ideas[0].revisions).toHaveLength(1)
  expect(saved.ideas[0].revisions[0].content.requirements[0].text).toBe(
    'Use indigo for focus indicators too'
  )
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await message.fill('FAIL_SPECIFICATION')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await openIdeaSpecification()
  await expect(specification.getByRole('alert')).toContainText('invalid content')
  await expect(specification).toContainText('Use indigo #4338CA')
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeDisabled()
})

test('Idea specification drafts directly from discussion without manually saving findings', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Choose an action color', 'Discussed color')
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Use indigo for primary actions')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  await openIdeaSpecification()
  await expect(page.getByText('Drafting from discussion…', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close Discussed color', exact: true }).click()
  const pendingDialog = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await expect(pendingDialog).toContainText('A draft is still being generated.')
  await pendingDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('tab', { name: 'Discussed color', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  await expect(
    page.getByText('Wait for specification generation before opening a floating window.', {
      exact: true
    })
  ).toBeVisible()
  expect(app!.windows()).toHaveLength(1)
  await editIdeaSpecification()
  const problem = page.getByRole('textbox', { name: 'Problem', exact: true })
  await expect(problem).toHaveValue('Choose an action color')
  await expect(page.getByRole('textbox', { name: 'Requirement R-001', exact: true })).toHaveValue(
    'Use indigo for primary actions'
  )
  await page.getByRole('button', { name: 'Specification actions', exact: true }).click()
  await expect(
    page.getByRole('menuitem', { name: 'Draft from discussion', exact: true })
  ).toBeDisabled()
  await page.keyboard.press('Escape')
  let reply = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  expect(reply.ok && reply.ideas[0]).toMatchObject({ findings: [], revisions: [] })
  await problem.fill('Primary actions need a distinct color')
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await openIdeaSpecification(true)
  await expect(problem).toHaveValue('Primary actions need a distinct color')
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 1 · Draft'
  )
  reply = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  if (!reply.ok) throw new Error(reply.error)
  expect(reply.ideas[0].revisions[0].reviewedAt).toBeNull()
  expect(reply.ideas[0].revisions[0].content.requirements[0].sources).toHaveLength(1)
  await editIdeaSpecification()
  await problem.fill('Temporary manual edit')
  await page.getByRole('button', { name: 'Add requirement', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Requirement R-002', exact: true })).toBeVisible()
  await specificationMenuAction('Discard edits')
  await expect(problem).toHaveValue('Primary actions need a distinct color')
  await expect(page.getByRole('textbox', { name: 'Requirement R-002', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeEnabled()
  await specificationMenuAction('Draft from discussion')
  await expect(problem).toHaveValue('Choose an action color')
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  reply = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  if (!reply.ok) throw new Error(reply.error)
  expect(reply.ideas[0].revisions[1].content.requirements[0].id).toBe(
    reply.ideas[0].revisions[0].content.requirements[0].id
  )
  expect(reply.ideas[0].revisions[1].content.requirements[0].number).toBe(
    reply.ideas[0].revisions[0].content.requirements[0].number
  )
})

test('Idea discovery retains personal history, focused decisions and exact reviewed revisions after restart', async () => {
  test.setTimeout(90_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Retain research before choosing a repository', 'Offline discovery')
  await expect(page.getByRole('heading', { name: 'Offline discovery', exact: true })).toBeVisible()
  const center = page.getByRole('tabpanel', { name: 'Offline discovery', exact: true })
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await expect(center.getByRole('textbox', { name: 'Idea title', exact: true })).toHaveCount(0)
  await expect(center.getByRole('textbox', { name: 'Research topic', exact: true })).toHaveCount(0)
  await expect(center.getByRole('combobox', { name: 'Worktree', exact: true })).toHaveCount(0)
  await expect(center.getByRole('combobox', { name: 'Permission level', exact: true })).toHaveCount(
    0
  )
  await expect(center.getByText('Read-only', { exact: true })).toBeVisible()
  await expect(center.getByText('planning', { exact: true })).toHaveCount(0)
  await right.getByRole('button', { name: 'Close Idea', exact: true }).click()
  await center.getByRole('button', { name: 'Idea overview', exact: true }).click()
  await expect(right.getByRole('heading', { name: 'Specification', exact: true })).toBeVisible()
  await expect(
    right.getByText('Retain research before choosing a repository', { exact: true })
  ).toBeVisible()

  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Personal evidence before attachment')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  const personal = await page.evaluate(async () => {
    const reply = await window.api.ideas.request({ action: 'state' })
    if (!reply.ok) throw new Error(reply.error)
    return reply.ideas[0]
  })
  expect(personal.projectId).toBeNull()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/idea-chat-first.png') })
  const repository = join(userData, 'idea-repository')
  await mkdir(repository)
  execFileSync('git', ['init', repository], { windowsHide: true })
  await createProject(repository)
  await page.getByRole('tab', { name: 'Offline discovery', exact: true }).click()
  await page.getByRole('button', { name: 'Attach Project', exact: true }).click()
  await page.getByRole('combobox', { name: 'Attach existing Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Project context', exact: true })
    .getByRole('button', { name: 'Attach Project', exact: true })
    .click()
  await expect(
    page
      .getByRole('complementary', { name: 'Supporting panel' })
      .getByText('E2E project', { exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Select discussion', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Start research chat', exact: true }).click()
  await expect(
    page
      .getByRole('region', { name: 'Idea discovery', exact: true })
      .getByRole('button', { name: 'Select discussion', exact: true })
  ).toBeVisible()
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Investigate local storage')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  await page
    .getByRole('region', { name: 'Conversation messages' })
    .getByText('Retained response', { exact: true })
    .hover()
  await page.getByRole('button', { name: 'Save finding', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Proposed finding', exact: true })).toHaveValue(
    'Retained response'
  )
  await page
    .getByRole('textbox', { name: 'Proposed finding', exact: true })
    .fill('Keep evidence in local storage')
  await page
    .getByRole('dialog', { name: 'Save a finding', exact: true })
    .getByRole('button', { name: 'Save finding', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Findings to review', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Adopt decision', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Decisions', exact: true })).toBeVisible()
  await page
    .getByRole('button', { name: 'Research chat 1: Retained response', exact: true })
    .click()
  await expect(page.locator('[data-place-highlight]')).toContainText('Retained response')
  await expect(page.getByRole('region', { name: 'Source message', exact: true })).toHaveCount(0)
  await page
    .getByRole('complementary', { name: 'Supporting panel' })
    .getByRole('tab', { name: 'Idea', exact: true })
    .click()
  await page.getByRole('button', { name: 'Add question', exact: true }).click()
  await page.getByRole('textbox', { name: 'New question', exact: true }).fill('Which format?')
  await page.getByRole('checkbox', { name: 'Blocks specification review', exact: true }).check()
  await page
    .getByRole('dialog', { name: 'Add question', exact: true })
    .getByRole('button', { name: 'Add question', exact: true })
    .click()
  await openIdeaSpecification(true)
  await page.getByRole('textbox', { name: 'Problem', exact: true }).fill('Evidence gets lost')
  await page
    .getByRole('textbox', { name: 'Intended behavior', exact: true })
    .fill('Reopen all evidence')
  await page.getByRole('textbox', { name: 'Requirement R-001', exact: true }).fill('Persist Ideas')
  await page
    .getByRole('textbox', { name: 'Criterion AC-001', exact: true })
    .fill('An Idea reopens after restart')
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Answer blocking question “Which format?”' }).click()
  await page.getByRole('button', { name: 'Answer', exact: true }).click()
  await page.getByRole('textbox', { name: 'Human answer', exact: true }).fill('JSON')
  await page.getByRole('button', { name: 'Save answer', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Human answer', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit answer', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Human answer', exact: true })).toHaveValue('JSON')
  await page.keyboard.press('Escape')
  await openIdeaSpecification(true)
  await expect(
    page.getByRole('button', { name: 'Answer changed since revision 1 for “Which format?”' })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  const stale = await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const idea = state.ideas[0]
    return window.api.ideas.request({
      action: 'reviewSpecification',
      ideaId: idea.id,
      revisionId: idea.revisions[0].id
    })
  })
  expect(stale).toMatchObject({ ok: false })
  await expect(page.getByRole('button', { name: 'Review revision 2', exact: true })).toBeDisabled()
  await page.getByRole('combobox', { name: /^Choose the covering requirement/ }).click()
  await page.getByRole('option', { name: /^R-001/ }).click()
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await page.getByRole('button', { name: 'Review revision 3', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 3 · Reviewed'
  )
  await editIdeaSpecification()
  await page.getByRole('textbox', { name: 'Non-goals', exact: true }).fill('Cloud storage')
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 4 · Draft'
  )
  await page.screenshot({ path: test.info().outputPath('idea-specification.png') })
  await page.getByRole('button', { name: 'Archive Idea', exact: true }).click()
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await openIdeaSpecification()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 4 · Draft'
  )
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeDisabled()
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Offline discovery', exact: true })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Archived Ideas', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Archived ideas', exact: true })
    .getByRole('button', { name: 'Offline discovery', exact: true })
    .click()
  await page.getByRole('button', { name: 'Reopen Idea', exact: true }).click()
  await closeApp()
  await launchApp()
  await expect(page.getByRole('tab', { name: 'Offline discovery', exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Offline discovery', exact: true }).click()
  await openIdeaSpecification(true)
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 4 · Draft'
  )
  const restored = await page.evaluate(async () => window.api.ideas.request({ action: 'state' }))
  expect(restored).toMatchObject({
    ok: true,
    ideas: [
      {
        id: personal.id,
        archived: false,
        revisions: [
          { reviewedAt: null },
          { reviewedAt: null },
          { reviewedAt: expect.any(String) },
          { reviewedAt: null }
        ]
      }
    ]
  })
})

test('Idea specification protects structural edits, evidence edits, stale drafts and floating transfer', async () => {
  test.setTimeout(90_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const idea = await page.evaluate(async () => {
    const created = await window.api.ideas.request({
      action: 'create',
      title: 'Draft safety',
      objective: 'Preserve unsaved work'
    })
    if (!created.ok) throw new Error(created.error)
    const idea = { id: created.ideaId }
    const content = {
      problem: 'Evidence is fragile',
      intendedBehavior: 'Retain drafts',
      constraints: '',
      nonGoals: '',
      decisionIds: [],
      sources: [],
      requirements: ['Keep local data', 'Keep source references'].map((text, index) => ({
        id: crypto.randomUUID(),
        number: index + 1,
        text,
        acceptanceCriteria: [
          {
            id: crypto.randomUUID(),
            number: index + 1,
            text: 'Survives restart',
            sources: []
          }
        ],
        sources: [],
        decisionIds: [],
        questionIds: []
      }))
    }
    await window.api.ideas.request({
      action: 'addQuestion',
      ideaId: idea.id,
      text: 'How are drafts retained?',
      blocking: false
    })
    const draft = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: null,
      content
    })
    if (!draft.ok) throw new Error(draft.error)
    const saved = await window.api.ideas.request({ action: 'state' })
    if (!saved.ok) throw new Error(saved.error)
    return saved.ideas[0]
  })
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
  await page.getByRole('main').getByRole('button', { name: 'Draft safety', exact: true }).click()
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Source for an evidence-only edit')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  await page.locator('summary').filter({ hasText: 'How are drafts retained?' }).click()
  await page.getByRole('button', { name: 'Answer', exact: true }).click()
  await page
    .getByRole('textbox', { name: 'Human answer', exact: true })
    .fill('Keep this pending answer')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
  await expect(
    page
      .getByRole('complementary', { name: 'Supporting panel' })
      .getByRole('heading', { name: 'Specification', exact: true })
  ).toHaveCount(0)
  await page.getByRole('tab', { name: 'Draft safety', exact: true }).click()
  await page.getByRole('button', { name: 'Answer', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Human answer', exact: true })).toHaveValue(
    'Keep this pending answer'
  )
  await page.keyboard.press('Escape')
  await openIdeaSpecification(true)
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeEnabled()
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Remove requirement R-002', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Close Draft safety', exact: true }).click()
  const unsaved = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await expect(unsaved.getByText('Specification', { exact: true })).toBeVisible()
  await expect(
    unsaved.getByText('Saved requirement R-002 (removed)', { exact: true })
  ).toBeVisible()
  await expect(unsaved).toContainText('Discarding restores specification revision 1.')
  await unsaved.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('tab', { name: 'Draft safety', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  await expect(
    page.getByText('Save or discard the specification draft before opening a floating window.', {
      exact: true
    })
  ).toBeVisible()
  expect(app!.windows()).toHaveLength(1)
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Review revision 2', exact: true })).toBeEnabled()
  await editIdeaSpecification()
  await page.getByRole('combobox', { name: 'Evidence', exact: true }).last().click()
  await page.getByRole('option', { name: /assistant: Retained response/ }).click()
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeEnabled()
  await page.getByRole('combobox', { name: 'Evidence', exact: true }).last().click()
  await page.getByRole('option', { name: /assistant: Retained response/ }).click()
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeDisabled()
  await page.getByRole('combobox', { name: 'Evidence', exact: true }).last().click()
  await page.getByRole('option', { name: /assistant: Retained response/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Review revision 2', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Close Draft safety', exact: true }).click()
  await expect(unsaved).toBeVisible()
  await unsaved.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page
    .getByRole('textbox', { name: 'Problem', exact: true })
    .fill('My retained unsaved problem')
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
  await page.getByRole('tab', { name: 'Draft safety', exact: true }).click()
  await openIdeaSpecification(true)
  await expect(page.getByRole('textbox', { name: 'Problem', exact: true })).toHaveValue(
    'My retained unsaved problem'
  )

  await page.evaluate(async (ideaId) => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const idea = state.ideas.find((idea) => idea.id === ideaId)!
    const base = idea.revisions.at(-1)!
    const reply = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId,
      baseRevisionId: base.id,
      content: { ...base.content, problem: 'Another view saved this problem' }
    })
    if (!reply.ok) throw new Error(reply.error)
  }, idea.id)
  await expect(
    page.getByText(
      'The saved specification changed. Your draft is retained; compare revisions before reloading.',
      { exact: true }
    )
  ).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Problem', exact: true })).toHaveValue(
    'My retained unsaved problem'
  )
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(
    page.getByRole('alert').filter({ hasText: 'The specification changed' })
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Discard draft and reload current revision', exact: true })
    .click()
  await expect(page.getByRole('textbox', { name: 'Problem', exact: true })).toHaveValue(
    'Another view saved this problem'
  )
})

test('Idea Project removal is rejected before child runs are discarded', async () => {
  await createAndOpenProject()
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const projectId = state.projects[0].id
    const idea = await window.api.ideas.request({
      action: 'create',
      title: 'Retain Project evidence',
      objective: 'Preserve child runs',
      projectId
    })
    if (!idea.ok) throw new Error(idea.error)
    const item = await window.api.projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Retained child',
      description: '',
      lifecycleState: 'draft',
      assistanceMode: true
    })
    if (!item.ok) throw new Error(item.error)
  })
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await page.getByRole('button', { name: 'Delete Project', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Delete Project', exact: true })
    .getByRole('button', { name: 'Confirm Delete', exact: true })
    .click()
  await expect(page.getByRole('alert')).toContainText('referenced by an Idea')
  expect(
    await page.evaluate(async () => window.api.projects.request({ action: 'state' }))
  ).toMatchObject({ ok: true, workItems: [expect.objectContaining({ name: 'Retained child' })] })
})

test('requirements and multiline criteria keep stable numbers and links across removal and restart', async () => {
  test.setTimeout(90_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Preserve requirement numbers and multiline criteria', 'Stable IDs')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep IDs stable')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await right.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await right.getByRole('button', { name: 'Keep finding', exact: true }).click()
  await right.getByRole('button', { name: 'Adopt decision', exact: true }).click()
  await right.getByRole('tab', { name: 'Idea', exact: true }).click()
  await right.getByRole('button', { name: 'Track question', exact: true }).click()
  await openIdeaSpecification(true)

  const gwt =
    'Given a saved specification\nWhen Cubit restarts\nThen the criterion keeps three lines'
  await page.getByRole('textbox', { name: 'Requirement R-001', exact: true }).fill('First rule')
  await page.getByRole('textbox', { name: 'Criterion AC-001', exact: true }).fill(gwt)
  const firstRequirement = page.getByRole('group', { name: 'R-001', exact: true })
  await firstRequirement.getByRole('button', { name: 'Add criterion', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Criterion AC-002', exact: true })).toBeVisible()
  await firstRequirement
    .getByRole('group', { name: 'AC-002', exact: true })
    .getByRole('button', { name: 'Remove criterion', exact: true })
    .click()
  await expect(page.getByRole('textbox', { name: 'Criterion AC-002', exact: true })).toHaveCount(0)
  await firstRequirement.getByRole('combobox', { name: 'Linked decisions', exact: true }).click()
  await page.getByRole('option', { name: 'Decision: Keep IDs stable', exact: true }).click()
  await page.keyboard.press('Escape')
  await firstRequirement.getByRole('combobox', { name: 'Linked questions', exact: true }).click()
  await page.getByRole('option', { name: 'Which format?', exact: true }).click()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Add requirement', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Requirement R-002', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add requirement', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Requirement R-003', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Remove requirement R-002', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Requirement R-002', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Add requirement', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Requirement R-004', exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Requirement R-003', exact: true }).fill('Third rule')
  await page.getByRole('textbox', { name: 'Criterion AC-004', exact: true }).fill('Verify third')
  await page.getByRole('textbox', { name: 'Requirement R-004', exact: true }).fill('Fourth rule')
  await page.getByRole('textbox', { name: 'Criterion AC-005', exact: true }).fill('Verify fourth')

  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  const document = page.getByRole('article', { name: 'Specification document', exact: true })
  await expect(document).toContainText('R-001 · First rule')
  await expect(document).toContainText('R-003 · Third rule')
  await expect(document).toContainText('R-004 · Fourth rule')
  await expect(document).not.toContainText('R-002')
  await expect(document).toContainText('AC-001')

  await closeApp()
  await launchApp()
  await page.getByRole('tab', { name: 'Stable IDs', exact: true }).click()
  await openIdeaSpecification(true)
  await expect(page.getByRole('textbox', { name: 'Criterion AC-001', exact: true })).toHaveValue(
    gwt
  )
  const restored = await page.evaluate(async () => window.api.ideas.request({ action: 'state' }))
  if (!restored.ok) throw new Error(restored.error)
  const saved = restored.ideas[0]
  const requirements = saved.revisions[0].content.requirements
  expect(requirements.map((requirement) => requirement.number)).toEqual([1, 3, 4])
  expect(requirements[0].acceptanceCriteria).toHaveLength(1)
  expect(requirements[0].acceptanceCriteria[0]).toMatchObject({ number: 1, text: gwt })
  expect(requirements[0].decisionIds).toEqual([saved.findings[0].id])
  expect(requirements[0].questionIds).toEqual([saved.questions[0].id])
})

test('an unfinished specification draft keeps its text in both views and names what a revision misses', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Accept unfinished text')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep half sentences')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await openIdeaSpecification(true)
  const problem = page.getByRole('textbox', { name: 'Problem', exact: true })
  const criterion = page.getByRole('textbox', { name: 'Criterion AC-001', exact: true })
  const save = page.getByRole('button', { name: 'Save specification draft', exact: true })
  const revisions = async (): Promise<number> => {
    const reply = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
    if (!reply.ok) throw new Error(reply.error)
    return reply.ideas[0].revisions.length
  }
  await problem.fill('Half a sen')
  const uncovered = page.getByText('Changes not yet in a revision', { exact: true })
  await expect(uncovered).toBeVisible()
  await criterion.fill('')
  await showSpecificationView('Document')
  await expect(uncovered).toBeHidden()
  const document = page.getByRole('article', { name: 'Specification document', exact: true })
  await expect(document).toContainText('Half a sen')
  await expect(document).toContainText('Keep half sentences')
  await showSpecificationView('Structured')
  await expect(problem).toHaveValue('Half a sen')
  await expect(criterion).toHaveValue('')
  await expect(page.getByRole('textbox', { name: 'Requirement R-001', exact: true })).toHaveValue(
    'Keep half sentences'
  )
  expect(await revisions()).toBe(0)

  await page.getByRole('textbox', { name: 'Intended behavior', exact: true }).fill('')
  await showSpecificationView('Document')
  await save.click()
  const refused = page.getByRole('alert').filter({ hasText: 'Complete the missing fields' })
  await expect(refused).toBeVisible()
  const missing = page.getByRole('group', { name: 'Review readiness', exact: true })
  await expect(missing.getByRole('button', { name: /is missing$/ })).toHaveText([
    'Intended behavior is missing',
    'R-001 · Criterion AC-001 is missing'
  ])
  await missing.getByRole('button', { name: 'R-001 · Criterion AC-001 is missing' }).click()
  await expect(criterion).toBeFocused()
  expect(await revisions()).toBe(0)

  await criterion.fill('Half sentences survive')
  await expect(missing.getByRole('button', { name: /is missing$/ })).toHaveText([
    'Intended behavior is missing'
  ])
  await page
    .getByRole('group', { name: 'AC-001', exact: true })
    .getByRole('button', { name: 'Remove criterion', exact: true })
    .click()
  await missing
    .getByRole('button', { name: 'R-001 · Acceptance criterion is missing', exact: true })
    .click()
  const add = page.getByRole('button', { name: 'Add criterion', exact: true })
  await expect(add).toBeFocused()
  await add.click()
  await page.getByRole('textbox', { name: /^Criterion AC-/ }).fill('Half sentences survive')
  await page.getByRole('textbox', { name: 'Intended behavior', exact: true }).fill('Keep them')
  await expect(refused).toHaveCount(0)
  await expect(missing.getByRole('button', { name: /is missing$/ })).toHaveCount(0)
  await save.click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 1 · Draft'
  )
  expect(await revisions()).toBe(1)
})

test('a comparison counts changes by record and a count opens its first change', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openRevisionComparison()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/specification-changes.png')
  })
  const counts = page.getByRole('group', { name: 'Changes between the revisions', exact: true })
  for (const name of ['1 added', '1 edited', '2 removed', '1 moved'])
    await expect(counts.getByRole('button', { name, exact: true })).toBeEnabled()

  await counts.getByRole('button', { name: '1 edited', exact: true }).click()
  const highlighted = page.locator('[data-place-highlight]')
  await expect(highlighted).toContainText('A log older than 14 days is deleted')
  await expect(highlighted).toBeInViewport()
  await expect(highlighted).toBeFocused()
  await counts.getByRole('button', { name: '1 moved', exact: true }).click()
  await expect(highlighted).toContainText('Moved from position 4')
  await counts.getByRole('button', { name: '2 removed', exact: true }).click()
  await expect(highlighted).toContainText('Logs of area 2 are kept')
  await expect(page.getByText('Withdrawn', { exact: true })).toHaveCount(1)
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/specification-changes-reveal.png')
  })

  // Comparing a revision with itself leaves nothing to open.
  await page.getByRole('combobox', { name: 'Earlier revision', exact: true }).click()
  await page.getByRole('option', { name: 'Revision 2 · Draft', exact: true }).click()
  await expect(counts.getByRole('button', { name: '0 edited', exact: true })).toBeDisabled()
})

test('a specification is checked while it is edited and its review lists every gap with a way to fix it', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openOutdatedSpecification()
  const readiness = page.getByRole('group', { name: 'Review readiness', exact: true })
  await readiness.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/specification-readiness.png')
  })
  const review = page.getByRole('button', { name: /^Review revision \d$/ })
  const save = page.getByRole('button', { name: 'Save specification draft', exact: true })
  const decision = 'Send a weekly log summary by email'
  const uncovered = `No requirement covers decision “${decision}”`
  await expect(readiness.getByRole('region', { name: '3 to resolve', exact: true })).toBeVisible()
  await expect(readiness.getByRole('region', { name: '1 warning', exact: true })).toContainText(
    'R-003 has no evidence'
  )
  await expect(
    readiness.getByRole('region', { name: '1 optional question', exact: true })
  ).toContainText('Which icon')
  await expect(review).toBeDisabled()

  const changed = readiness
    .getByRole('listitem')
    .filter({ hasText: 'Answer changed since revision 1 for “How long are logs kept?”' })
  await changed.getByRole('button', { name: 'R-014', exact: true }).click()
  const retention = page.getByRole('textbox', { name: 'Requirement R-014', exact: true })
  await expect(retention).toBeFocused()
  await retention.fill('Logs are kept for 90 days')

  // An edit that leaves a requirement without a criterion is named at once, and nothing takes focus.
  const criterion = page.getByRole('group', { name: 'AC-003', exact: true })
  await criterion.getByRole('button', { name: 'Remove criterion', exact: true }).click()
  const gap = 'R-003 · Acceptance criterion is missing'
  const thirdRequirement = page.getByRole('group', { name: 'R-003', exact: true })
  await expect(thirdRequirement.getByRole('note')).toHaveText(gap)
  const add = thirdRequirement.getByRole('button', { name: 'Add criterion', exact: true })
  await expect(add).not.toBeFocused()
  await readiness.getByRole('button', { name: gap, exact: true }).click()
  await expect(add).toBeFocused()
  await add.click()
  await thirdRequirement.getByRole('textbox', { name: /^Criterion AC-/ }).fill('No dialog opens')
  await expect(readiness.getByRole('button', { name: gap, exact: true })).toHaveCount(0)
  await save.click()

  // Saving lists the decision, which is not coverage.
  await expect(readiness.getByRole('region', { name: '1 to resolve', exact: true })).toContainText(
    uncovered
  )
  await expect(review).toBeDisabled()
  const refused = await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const idea = state.ideas[0]
    return window.api.ideas.request({
      action: 'reviewSpecification',
      ideaId: idea.id,
      revisionId: idea.revisions[1].id
    })
  })
  expect(refused).toMatchObject({ ok: false, error: uncovered })
  await readiness.getByRole('button', { name: uncovered, exact: true }).click()
  await expect(page.locator('[data-finding]')).toBeFocused()

  await readiness.getByRole('button', { name: 'Exclude…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Exclude from this revision', exact: true })
  const exclude = dialog.getByRole('button', { name: 'Exclude', exact: true })
  await expect(exclude).toBeDisabled()
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Email comes in the next release')
  await exclude.click()
  await expect(dialog).toBeHidden()
  const excluded = readiness.getByRole('region', { name: 'Excluded scope', exact: true })
  await expect(excluded).toContainText(decision)
  await expect(review).toBeEnabled()
  await excluded.getByRole('button', { name: `Include “${decision}” again`, exact: true }).click()
  await expect(review).toBeDisabled()

  // The other way to resolve it is to name the requirement that covers it.
  await readiness.getByRole('combobox', { name: /^Choose the covering requirement/ }).click()
  await page.getByRole('option', { name: /^R-003/ }).click()
  await expect(readiness.getByRole('button', { name: uncovered, exact: true })).toHaveCount(0)
  await save.click()
  await expect(page.getByText('Ready to review', { exact: true })).toBeVisible()
  await expect(readiness.getByRole('region', { name: '1 optional question' })).toBeVisible()
  await review.click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 3 · Reviewed'
  )
})

test('the Breakdown shows what its specification leaves out and why', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openOutdatedSpecification()
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  const readiness = page.getByRole('group', { name: 'Review readiness', exact: true })
  await readiness.getByRole('button', { name: 'Exclude…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Exclude from this revision', exact: true })
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Email comes in the next release')
  await dialog.getByRole('button', { name: 'Exclude', exact: true }).click()
  await page.getByRole('button', { name: 'Review revision 2', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Generate task breakdown', exact: true })
  ).toBeEnabled()
  const excluded = page.getByRole('region', { name: 'Excluded scope', exact: true })
  // Once in the review and once in the Breakdown. A reviewed revision cannot include it again.
  await expect(excluded).toHaveCount(2)
  await expect(excluded.last()).toContainText('Send a weekly log summary by email')
  await expect(excluded.last()).toContainText('Email comes in the next release')
  await expect(excluded.getByRole('button')).toHaveCount(0)
  await excluded.last().scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/breakdown-exclusion.png')
  })
})
