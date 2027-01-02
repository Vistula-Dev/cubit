import { execFileSync } from 'node:child_process'
import { mkdir, readdir, realpath, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import type { Idea } from '../src/shared/ideas/ideas'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { createRepository, git } from './support/repository'
import {
  attachProjectToIdea,
  createIdea,
  createProject,
  editIdeaSpecification,
  openIdeaSpecification,
  openIdeas,
  saveLatestFinding,
  sendMessage,
  showSpecificationView
} from './support/steps'

test('Idea overview organizes tracked and suggested questions and remembers discarded suggestions', async () => {
  await createProject()
  await createIdea('Clarify open questions', 'Question controls')
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await expect(right.getByText('No project attached', { exact: true })).toBeVisible()
  await right.getByRole('button', { name: 'Edit objective', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Edit Idea', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  const attach = right.getByRole('button', { name: 'Attach Project', exact: true })
  const icon = await attach.locator('svg').evaluate((element) => element.outerHTML)
  await attach.click()
  const project = page.getByRole('dialog', { name: 'Project context', exact: true })
  await project.getByRole('combobox', { name: 'Attach existing Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()
  await project.getByRole('button', { name: 'Attach Project', exact: true }).click()
  await expect(right.getByText('E2E project', { exact: true })).toBeVisible()
  expect(
    await right
      .getByRole('button', { name: 'Change Project', exact: true })
      .locator('svg')
      .evaluate((element) => element.outerHTML)
  ).toBe(icon)
  await right.getByRole('button', { name: 'Add question', exact: true }).click()
  const addQuestion = page.getByRole('dialog', { name: 'Add question', exact: true })
  await addQuestion
    .getByRole('textbox', { name: 'New question', exact: true })
    .fill('Existing tracked question')
  await addQuestion.getByRole('button', { name: 'Add question', exact: true }).click()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Discuss both questions')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const blocker = right.getByRole('group', { name: 'Which format?', exact: true })
  const suggestion = right.getByRole('group', { name: 'Which theme?', exact: true })
  await expect(blocker).toBeVisible()
  await expect(suggestion).toBeVisible()
  await expect(right.getByText('Suggested questions', { exact: true })).toHaveCount(1)
  await expect(right.getByText('Suggested question', { exact: true })).toHaveCount(0)
  await expect(
    blocker.getByRole('img', { name: 'Suggested review blocker', exact: true })
  ).toBeVisible()
  await expect(
    suggestion.getByRole('img', { name: 'Suggested review blocker', exact: true })
  ).toHaveCount(0)
  await blocker.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/idea-overview-questions.png')
  })
  const discard = blocker.getByRole('button', { name: 'Discard suggested question', exact: true })
  await suggestion.getByRole('button', { name: 'Track question', exact: true }).click()
  await expect(right.locator('summary').filter({ hasText: 'Which theme?' })).toBeVisible()
  await discard.click()
  await expect(blocker).toHaveCount(0)
  await right.getByRole('button', { name: 'Extract new suggestions', exact: true }).click()
  await expect(right.getByText('Reading discussion…', { exact: true })).toHaveCount(0)
  await expect(blocker).toHaveCount(0)
  await page.reload()
  await right.getByRole('button', { name: 'Extract new suggestions', exact: true }).click()
  await expect(right.getByText('Reading discussion…', { exact: true })).toHaveCount(0)
  await expect(blocker).toHaveCount(0)
  const state = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  expect(state.ok && state.ideas[0].dismissedQuestions).toEqual(['Which format?'])
})

test('reviewed Idea delivery generates editable slices, creates one local batch, retains sources and adopts changes after restart', async () => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const repository = join(userData, 'delivery-repository')
  await mkdir(repository)
  execFileSync('git', ['init', repository], { windowsHide: true })
  await createProject(repository)
  await createIdea('Recognizable action indicators', 'Local delivery journey')
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Use indigo for action indicators')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  await openIdeaSpecification()
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await page.getByRole('button', { name: 'Review revision 1', exact: true }).click()
  await page.getByRole('button', { name: 'Generate task breakdown', exact: true }).click()
  const controls = page.getByRole('group', { name: 'Task breakdown controls', exact: true })
  await expect(
    controls.getByRole('button', { name: 'Mark breakdown reviewed', exact: true })
  ).toBeVisible()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 950))
  expect(await controls.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true
  )
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const tickets = page.getByRole('region', { name: 'Tickets', exact: true })
  await expect(tickets.getByText('Deliver action indicators', { exact: true })).toBeVisible()
  await expect(tickets.getByRole('button', { name: 'Add ticket', exact: true })).toBeDisabled()
  await expect(tickets.getByRole('textbox', { name: 'Ticket title', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit breakdown', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Ticket title', exact: true })).toHaveValue(
    'Deliver action indicators'
  )
  await expect(
    page.getByRole('button', { name: 'Create local Work Item batch', exact: true })
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Split ticket', exact: true }).click()
  await expect(tickets.getByText('2 of 2', { exact: true })).toBeVisible()
  await tickets.getByRole('button', { name: 'Add ticket', exact: true }).click()
  const previous = tickets.getByRole('button', { name: 'Previous ticket', exact: true })
  await previous.press('Enter')
  await expect(previous).toBeFocused()
  await expect(tickets.getByText('2 of 3', { exact: true })).toBeVisible()
  await tickets.getByRole('button', { name: 'Next ticket', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Remove ticket', exact: true }).click()
  await expect(tickets.getByText('2 of 2', { exact: true })).toBeVisible()
  await page
    .getByRole('textbox', { name: 'Ticket title', exact: true })
    .fill('Second indicator slice')
  await tickets.getByRole('button', { name: 'Previous ticket', exact: true }).press('Enter')
  await expect(page.getByRole('textbox', { name: 'Ticket title', exact: true })).toHaveValue(
    'Deliver action indicators'
  )
  await tickets.getByRole('button', { name: 'Next ticket', exact: true }).press('Enter')
  await expect(page.getByRole('textbox', { name: 'Ticket title', exact: true })).toHaveValue(
    'Second indicator slice'
  )
  await page.getByRole('button', { name: 'Save breakdown draft', exact: true }).click()
  await expect(page.getByText(/Breakdown \d+ - Draft/)).toBeVisible()
  const savedTickets = await page.evaluate(async () => {
    const reply = await window.api.ideas.request({ action: 'state' })
    if (!reply.ok) throw new Error(reply.error)
    return reply.ideas[0].breakdowns!.at(-1)!.content.tickets
  })
  expect(savedTickets.map(({ title }) => title)).toEqual([
    'Deliver action indicators',
    'Second indicator slice'
  ])
  expect(savedTickets.every(({ requirementIds }) => requirementIds.length === 1)).toBe(true)
  await page.getByRole('button', { name: 'Merge ticket', exact: true }).click()
  const merge = page.getByRole('dialog', { name: 'Merge ticket', exact: true })
  await merge.getByRole('combobox', { name: 'Merge into', exact: true }).click()
  await merge.getByRole('option', { name: 'Deliver action indicators', exact: true }).click()
  await merge.getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(tickets.getByText('1 of 1', { exact: true })).toBeVisible()
  await tickets.getByRole('button', { name: 'Add ticket', exact: true }).click()
  await expect(tickets.getByText('2 of 2', { exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Ticket title', exact: true }).fill('New temporary slice')
  await page.getByRole('combobox', { name: 'Requirement references', exact: true }).click()
  await page
    .getByRole('option', { name: 'R-001 · Use indigo for action indicators', exact: true })
    .click()
  await tickets.getByRole('button', { name: 'Previous ticket', exact: true }).click()
  await tickets.getByRole('button', { name: 'Next ticket', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Ticket title', exact: true })).toHaveValue(
    'New temporary slice'
  )
  await expect(
    page
      .getByRole('region', { name: 'Ticket: New temporary slice', exact: true })
      .locator('.mantine-Pill-label')
      .getByText('R-001 · Use indigo for action indicators', { exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Remove ticket', exact: true }).click()
  await expect(tickets.getByText('1 of 1', { exact: true })).toBeVisible()
  await page
    .getByRole('textbox', { name: 'Ticket title', exact: true })
    .fill('Reviewed action indicators')
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('First objective line\nSecond objective line')
  await page.getByRole('button', { name: 'Close Local delivery journey', exact: true }).click()
  const unsaved = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await expect(unsaved.getByText('Task breakdown', { exact: false }).first()).toBeVisible()
  await unsaved.getByRole('button', { name: 'View changes', exact: true }).click()
  await expect(unsaved.getByRole('region', { name: /: Objective$/ })).toContainText(
    'Second objective line'
  )
  await expect(unsaved).toContainText(/Discarding restores task breakdown \d+\./)
  await unsaved.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(tickets.locator('select[multiple]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Finish editing breakdown', exact: true }).click()
  await expect(tickets.getByRole('textbox', { name: 'Ticket title', exact: true })).toHaveCount(0)
  await expect(tickets.getByText('Reviewed action indicators', { exact: true })).toBeVisible()
  await expect(tickets.getByRole('button', { name: 'Add ticket', exact: true })).toBeDisabled()
  await expect(
    page.getByText('Covered by: Reviewed action indicators', { exact: true })
  ).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/idea-breakdown.png') })
  await page.getByRole('button', { name: 'Edit breakdown', exact: true }).click()
  await page.getByRole('button', { name: 'Save breakdown draft', exact: true }).click()
  await page.getByRole('button', { name: 'Mark breakdown reviewed', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Create local Work Item batch', exact: true })
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Idea overview', exact: true }).click()
  await page.getByRole('button', { name: 'Attach Project', exact: true }).click()
  await page.getByRole('combobox', { name: 'Attach existing Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Project context', exact: true })
    .getByRole('button', { name: 'Attach Project', exact: true })
    .click()
  await page.getByRole('button', { name: 'Create local Work Item batch', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Open Work Item: Reviewed action indicators', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Open Work Item: Reviewed action indicators', exact: true })
  ).toHaveCount(1)
  await page.getByRole('button', { name: 'Reconcile local batch', exact: true }).click()
  const persisted = await page.evaluate(async () => {
    const projects = await window.api.projects.request({ action: 'state' })
    const ideas = await window.api.ideas.request({ action: 'state' })
    if (!projects.ok || !ideas.ok) throw Error('Cannot read delivery state')
    return { items: projects.workItems, idea: ideas.ideas[0] }
  })
  expect(persisted.items).toHaveLength(1)
  expect(persisted.items[0]).toMatchObject({
    workspace: null,
    implementationRuns: [],
    executionInput: { ideaId: persisted.idea.id, ticket: { title: 'Reviewed action indicators' } }
  })
  await page
    .getByRole('button', { name: 'Open Work Item: Reviewed action indicators', exact: true })
    .click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  await expect(description).toContainText('First objective line')
  expect(await description.innerHTML()).toContain('First objective line<br>Second objective line')
  await details.getByText('Accepted Idea ticket', { exact: true }).click()
  const scope = details.getByRole('region', { name: 'Accepted Idea ticket', exact: true })
  await expect(scope.getByRole('heading', { name: 'Requirements', exact: true })).toBeVisible()
  await expect(scope.getByText('Use indigo for action indicators', { exact: true })).toBeVisible()
  await expect(details.getByRole('switch', { name: 'Assistance mode' })).toBeVisible()
  expect(
    await details
      .getByRole('switch', { name: 'Assistance mode' })
      .evaluate(
        (node, card) =>
          Boolean(node.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING),
        await scope.elementHandle()
      )
  ).toBe(true)
  await details.getByRole('link', { name: 'Local delivery journey', exact: true }).click()
  await openIdeaSpecification(true)
  await page
    .getByRole('textbox', { name: 'Constraints', exact: true })
    .fill('High contrast indicators')
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await page.getByRole('button', { name: 'Review revision 2', exact: true }).click()
  await expect(page.getByText('Needs your assessment', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Triggered by: Shared constraints', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Adopt reviewed specification', exact: true }).click()
  await expect(page.getByText('Current accepted specification', { exact: true })).toBeVisible()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/specification-local-delivery.png')
  })
  expect(errors).toEqual([])
  await closeApp()
  await launchApp()
  const restored = await page.evaluate(async () => window.api.projects.request({ action: 'state' }))
  expect(restored.ok && restored.workItems).toHaveLength(1)
  if (!restored.ok) throw Error(restored.error)
  expect(restored.workItems[0].executionInput?.constraints).toBe('High contrast indicators')
  expect(restored.workItems[0].timeline.at(-1)?.type).toBe('moved_to_draft')
})

test('Idea results follow the planning pattern with a readable proposal and explicit editing and review', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Choose a clear action color', 'Readable discovery')
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Use indigo for primary actions')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const actions = page.getByRole('group', { name: 'Idea specification actions', exact: true })
  await expect(actions).toBeVisible()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/idea-chat-plan-pattern.png')
  })
  await actions.getByRole('button', { name: 'Draft specification', exact: true }).click()
  const document = page.getByRole('article', { name: 'Specification document', exact: true })
  await expect(document).toContainText('Use indigo for primary actions')
  const sources = document.getByRole('region', { name: 'Source messages', exact: true })
  const evidence = sources.getByRole('button', {
    name: 'Readable discovery: Use indigo for primary actions',
    exact: true
  })
  await expect(evidence).toBeVisible()
  await evidence.hover()
  await expect(page.getByRole('tooltip')).toContainText(
    'Readable discovery: Use indigo for primary actions'
  )
  await evidence.click()
  await expect(page.locator('[data-place-highlight]')).toContainText(
    'Use indigo for primary actions'
  )
  await expect(page.getByRole('region', { name: 'Source message', exact: true })).toHaveCount(0)
  await openIdeaSpecification()
  await expect(page.getByRole('textbox', { name: 'Problem', exact: true })).toHaveCount(0)
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Proposal · unsaved'
  )
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/idea-specification-document.png')
  })
  await editIdeaSpecification()
  await page
    .getByRole('textbox', { name: 'Problem', exact: true })
    .fill('Primary actions need a recognizable color')
  await page.getByRole('textbox', { name: 'Non-goals', exact: true }).fill('Do not alter fonts')
  await showSpecificationView('Document')
  await expect(document).toContainText('Primary actions need a recognizable color')
  await expect(page.getByRole('textbox', { name: 'Problem', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 1 · Draft'
  )
  await page.getByRole('button', { name: 'Review revision 1', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 1 · Reviewed'
  )
  await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const idea = state.ideas[0],
      revision = idea.revisions.at(-1)!
    const reply = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: revision.id,
      content: {
        ...revision.content,
        problem: 'A newer saved definition',
        constraints: 'x'.repeat(500),
        nonGoals: ''
      }
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await expect(page.getByRole('button', { name: 'Review revision 2', exact: true })).toBeDisabled()
  await expect(document).toContainText('Primary actions need a recognizable color')
  await page.getByRole('button', { name: 'Load current revision', exact: true }).click()
  await expect(document).toContainText('A newer saved definition')
  await expect(page.getByRole('button', { name: 'Review revision 2', exact: true })).toBeEnabled()
  await page.locator('summary').filter({ hasText: 'Compare saved revisions' }).click()
  const editor = page.getByRole('region', { name: 'Idea specification editor', exact: true })
  const compare = editor.locator('details').filter({ hasText: 'Compare saved revisions' })
  await expect(compare.locator('[data-change="edited"]').first()).toBeVisible()
  await expect(compare.locator('[data-change="removed"]').first()).toBeVisible()
  await expect(compare.locator('[data-change="added"]').first()).toBeVisible()
  expect(await compare.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  expect(await editor.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 950))
  const firstRevision = compare.getByRole('heading', {
    name: 'Revision 1 \u00b7 Reviewed',
    exact: true
  })
  const secondRevision = compare.getByRole('heading', {
    name: 'Revision 2 \u00b7 Draft',
    exact: true
  })
  await expect
    .poll(
      async () => (await secondRevision.boundingBox())!.y > (await firstRevision.boundingBox())!.y
    )
    .toBe(true)
  expect(await compare.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  expect(await editor.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await editor.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect(
    page.getByRole('button', { name: 'Back to discussion', exact: true })
  ).toBeInViewport({ ratio: 1 })
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/specification-comparison.png')
  })
})

test('Ideas creator separates active entries and opens archived entries in a modal', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openIdeas()
  await page.evaluate(async () => {
    for (const title of [
      'First active Idea',
      'Second active Idea',
      'First archived Idea',
      'Second archived Idea'
    ]) {
      const reply = await window.api.ideas.request({ action: 'create', title, objective: title })
      if (!reply.ok) throw new Error(reply.error)
      if (title.includes('archived')) {
        await window.api.ideas.request({
          action: 'archive',
          ideaId: reply.ideaId,
          archived: true
        })
      }
    }
  })
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'Your Ideas', exact: true })).toBeVisible()
  await expect(main.getByRole('separator')).toBeVisible()
  await expect(main.getByRole('checkbox', { name: 'Show archived Ideas' })).toHaveCount(0)
  const active = main.getByRole('list', { name: 'Your Ideas', exact: true })
  await expect(active.getByRole('button')).toHaveText([
    'First active IdeaPersonal',
    'Second active IdeaPersonal'
  ])
  await active.getByRole('button', { name: 'First active Idea', exact: true }).press('Enter')
  await expect(page.getByRole('heading', { name: 'First active Idea', exact: true })).toBeVisible()
  await openIdeas()
  const archivedButton = main.getByRole('button', { name: 'Archived Ideas', exact: true })
  await archivedButton.click()
  const modal = page.getByRole('dialog', { name: 'Archived ideas', exact: true })
  const archived = modal.getByRole('list', { name: 'Archived ideas', exact: true })
  await expect(archived.getByRole('button')).toHaveText([
    'First archived IdeaPersonal',
    'Second archived IdeaPersonal'
  ])
  await expect(modal).toHaveCSS('opacity', '1')
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/archived-ideas.png') })
  await modal.press('Escape')
  await expect(modal).toHaveCount(0)
  await archivedButton.click()
  const entry = modal.getByRole('button', { name: 'Second archived Idea', exact: true })
  await entry.click({ position: { x: 8, y: 8 } })
  await expect(modal).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Second archived Idea', exact: true })
  ).toBeVisible()
  await openIdeas()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/your-ideas.png') })
})

test('Idea discussion controls select uniquely named chats and save a finding from message actions', async () => {
  await createIdea('Explore navigation', 'Discussion controls')
  const discovery = page.getByRole('region', { name: 'Idea discovery', exact: true })
  const selector = discovery.getByRole('button', { name: 'Select discussion', exact: true })
  await expect(selector).toHaveText('Main discussion')
  await expect(
    page.getByText('Discuss your idea, then review a generated specification', { exact: true })
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Idea overview', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Idea', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Archive Idea', exact: true })).toBeVisible()
  await selector.click()
  await expect(
    page.getByRole('menuitem', { name: 'Main discussion', exact: true })
  ).toHaveAttribute('aria-current', 'true')
  await page.getByRole('menuitem', { name: 'Start research chat', exact: true }).click()
  await expect(selector).toHaveText('Research chat 1')
  await selector.click()
  await expect(
    page.getByRole('menuitem', { name: 'Research chat 1', exact: true })
  ).toHaveAttribute('aria-current', 'true')
  await page.getByRole('menuitem', { name: 'Start research chat', exact: true }).click()
  await expect(selector).toHaveText('Research chat 2')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Research one detail')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await expect(messages).toContainText('Retained response')
  await messages.getByText('Retained response', { exact: true }).hover()
  const finding = messages.getByRole('button', { name: 'Save finding', exact: true }).last()
  await expect(finding).toBeVisible()
  await finding.click()
  await expect(page.getByRole('dialog', { name: 'Save a finding', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await selector.click()
  await expect(
    page.getByRole('menuitem', { name: 'Research chat 2', exact: true })
  ).toHaveAttribute('aria-current', 'true')
  await page.getByRole('menuitem', { name: 'Main discussion', exact: true }).click()
  await expect(selector).toHaveText('Main discussion')
  const longName = 'Research chat about a particularly long question '.repeat(4).trim()
  await page.evaluate(async (title) => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const result = await window.api.ideas.request({
      action: 'startDiscussion',
      ideaId: state.ideas[0].id,
      title
    })
    if (!result.ok) throw new Error(result.error)
  }, longName)
  await selector.click()
  const menu = page.getByRole('menu')
  const longEntry = menu.getByRole('menuitem', { name: longName, exact: true })
  await expect(longEntry).toBeVisible()
  expect(
    await longEntry
      .locator('span.truncate')
      .evaluate((element) => element.scrollWidth > element.clientWidth)
  ).toBe(true)
  await longEntry.click()
  await expect(selector).toHaveAttribute('title', longName)
  expect(
    await selector
      .locator('span.truncate')
      .evaluate((element) => element.scrollWidth > element.clientWidth)
  ).toBe(true)
  await selector.click()
  await page.getByRole('menuitem', { name: 'Main discussion', exact: true }).click()
  await page.getByRole('button', { name: 'Archive Idea', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Idea', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Reopen Idea', exact: true })).toBeVisible()
  await selector.click()
  await expect(
    page.getByRole('menuitem', { name: 'Start research chat', exact: true })
  ).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Reopen Idea', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Idea', exact: true })).toBeEnabled()
})

test('Ideas navigation keeps the boundary that the user set', async () => {
  const navigation = page.getByRole('complementary', { name: 'Main navigation', exact: true })
  const ideas = navigation.getByRole('region', { name: 'Ideas', exact: true })
  const allIdeas = ideas.getByRole('button', { name: 'All Ideas', exact: true })
  await expect(ideas.getByRole('button', { name: 'Ideas', exact: true })).toHaveCount(0)
  await allIdeas.click()
  await expect(allIdeas).toHaveAttribute('aria-current', 'page')
  const ideasBox = (await ideas.boundingBox())!
  const handle = navigation.getByRole('separator', { name: 'Resize Projects and Ideas' })
  const conversationsHandle = navigation.getByRole('separator', {
    name: 'Resize Conversations and Projects'
  })
  const conversationSplit = await conversationsHandle.getAttribute('aria-valuenow')
  await handle.press('ArrowUp')
  await expect(handle).toHaveAttribute('aria-valuenow', '62')
  expect((await ideas.boundingBox())!.height).toBeGreaterThan(ideasBox.height)
  await expect(conversationsHandle).toHaveAttribute('aria-valuenow', conversationSplit!)
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 50, { steps: 5 })
  await page.mouse.up()
  const split = await handle.getAttribute('aria-valuenow')
  expect(Number(split)).toBeLessThan(62)
  await page.reload()
  await expect(handle).toHaveAttribute('aria-valuenow', split!)
  await conversationsHandle.press('ArrowUp')
  await expect(conversationsHandle).toHaveAttribute(
    'aria-valuenow',
    String(Number(conversationSplit) - 5)
  )
})

test('navigation lists Ideas in Personal and project groups or by recent activity', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createProject()
  await expect(
    page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'E2E project', exact: true })
  ).toBeVisible()
  const ids = await page.evaluate(async () => {
    const projects = await window.api.projects.request({ action: 'state' })
    if (!projects.ok) throw new Error(projects.error)
    const create = async (title: string, projectId?: string): Promise<string> => {
      const reply = await window.api.ideas.request({
        action: 'create',
        title,
        objective: title,
        ...(projectId ? { projectId } : {})
      })
      if (!reply.ok) throw new Error(reply.error)
      return reply.ideaId
    }
    const personal = await create('Personal exploration')
    const attached = await create('Project exploration', projects.projects[0].id)
    const archived = await create('Archived exploration')
    await window.api.ideas.request({ action: 'archive', ideaId: archived, archived: true })
    return { personal, attached, projectId: projects.projects[0].id }
  })
  const navigation = page.getByRole('complementary', { name: 'Main navigation', exact: true })
  const ideas = navigation.getByRole('region', { name: 'Ideas', exact: true })
  await expect(
    ideas.getByRole('button', { name: 'Personal exploration', exact: true })
  ).toBeVisible()
  await expect(
    ideas.getByRole('button', { name: 'Archived exploration', exact: true })
  ).toHaveCount(0)
  const navigationBox = (await navigation.boundingBox())!
  for (const name of [
    'Recent conversations',
    'Grouped conversations',
    'Recent Ideas',
    'Ideas by project',
    'New Idea'
  ]) {
    const control = navigation.getByRole('button', { name, exact: true })
    await expect(control).toBeInViewport({ ratio: 1 })
    const controlBox = (await control.boundingBox())!
    expect(controlBox.x + controlBox.width, name).toBeLessThanOrEqual(
      navigationBox.x + navigationBox.width
    )
  }
  await expect(ideas.locator('[data-sidebar-row]')).toHaveText([
    'Project explorationE2E project',
    'Personal explorationPersonal'
  ])
  await ideas.getByRole('button', { name: 'Personal exploration', exact: true }).press('Enter')
  await expect(
    ideas.getByRole('button', { name: 'Personal exploration', exact: true })
  ).toHaveAttribute('aria-current', 'page')
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Make this Idea recently active')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )
  await expect(ideas.locator('[data-sidebar-row]').first()).toHaveAccessibleName(
    'Personal exploration'
  )
  await ideas.getByRole('button', { name: 'Ideas by project', exact: true }).click()
  await expect(ideas.getByRole('button', { name: /^Personal$/ })).toHaveAttribute(
    'aria-expanded',
    'true'
  )
  await expect(
    ideas.getByRole('button', { name: 'Project exploration', exact: true })
  ).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/idea-left-navigation.png') })
  await ideas.getByRole('button', { name: /^Personal$/ }).click()
  await expect(
    ideas.getByRole('button', { name: 'Personal exploration', exact: true })
  ).toHaveCount(0)
  await page.reload()
  await expect(
    ideas.getByRole('button', { name: 'Ideas by project', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(ideas.getByRole('button', { name: /^Personal$/ })).toHaveAttribute(
    'aria-expanded',
    'false'
  )
  await page.evaluate(
    async ({ personal, projectId }) =>
      window.api.ideas.request({ action: 'attach', ideaId: personal, projectId }),
    ids
  )
  await expect(ideas.getByRole('button', { name: /^Personal$/ })).toHaveCount(0)
  await expect(
    ideas.getByRole('button', { name: 'Personal exploration', exact: true })
  ).toBeVisible()
  await expect(
    ideas.getByRole('button', { name: 'Personal exploration', exact: true })
  ).toHaveCount(1)
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/idea-left-navigation-attached.png')
  })
  await ideas.getByRole('button', { name: 'New Idea', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'New Idea', exact: true })).toBeVisible()
})

test('Project scaffolding from an Idea retains dismissed edits and creates only on submission', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Track actions locally')
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const scaffold = right.getByRole('button', { name: 'Create project from Idea', exact: true })
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  // Discovery shares the generation slot, and its suggestions only show once every reply is read.
  const discussionRead = async (replies: number): Promise<void> => {
    await expect(messages.getByText('Retained response', { exact: true })).toHaveCount(replies)
    await expect(right.getByRole('group', { name: 'Which format?', exact: true })).toBeVisible()
  }
  await expect(scaffold).toBeDisabled()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('FAIL_PROJECT')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await discussionRead(1)
  await scaffold.click()
  await expect(right.getByRole('alert')).toContainText('invalid JSON')
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Use TypeScript for Action Tracker')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await discussionRead(2)
  await scaffold.click()
  const dialog = page.getByRole('dialog', { name: 'New Project', exact: true })
  await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Action Tracker'
  )
  await expect(dialog.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
    'A TypeScript desktop application for tracking actions.'
  )
  await expect(dialog.getByRole('checkbox', { name: 'Create a new Git repository' })).toBeChecked()
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('My Action Tracker')
  await dialog
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('My edited description')
  await dialog.getByRole('textbox', { name: 'Repository location', exact: true }).fill(userData)
  await dialog
    .getByRole('textbox', { name: 'Repository name', exact: true })
    .fill('action-repository')
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => window.api.projects.request({ action: 'state' }))).toMatchObject(
    { ok: true, projects: [] }
  )
  await page.getByRole('button', { name: 'Close Track actions locally', exact: true }).click()
  await page
    .getByRole('region', { name: 'Ideas', exact: true })
    .getByRole('button', { name: 'Track actions locally', exact: true })
    .click()
  await scaffold.click()
  await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'My Action Tracker'
  )
  await expect(dialog.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
    'My edited description'
  )
  await expect(
    dialog.getByRole('textbox', { name: 'Repository location', exact: true })
  ).toHaveValue(userData)
  await expect(dialog.getByRole('textbox', { name: 'Repository name', exact: true })).toHaveValue(
    'action-repository'
  )
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(scaffold).toHaveCount(0)
  await expect(right.getByText('My Action Tracker', { exact: true })).toBeVisible()
  const projects = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  const ideas = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  if (!projects.ok || !ideas.ok) throw new Error('Could not read scaffolded Project')
  expect(projects.projects).toHaveLength(1)
  expect(ideas.ideas[0].projectId).toBe(projects.projects[0].id)
  expect(projects.projects[0].repositoryLocation).toBe(
    await realpath(join(userData, 'action-repository'))
  )
  expect(await readdir(join(userData, 'action-repository'))).toContain('.git')
})

test('Accepted work classifies exact differences, new uncovered scope, evidence-only edits, removed references, and delivered labels', async () => {
  test.setTimeout(90_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const repository = join(userData, 'impact-compare-repository')
  await mkdir(repository)
  execFileSync('git', ['init', repository], { windowsHide: true })
  await createProject(repository)
  await createIdea('Compare accepted work against reviewed specifications', 'Daily Briefing')
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Evidence for daily briefing')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Retained response'
  )

  const setup = await page.evaluate(async () => {
    const projects = await window.api.projects.request({ action: 'state' })
    const ideas = await window.api.ideas.request({ action: 'state' })
    if (!projects.ok || !ideas.ok) throw Error('Cannot read state')
    const projectId = projects.projects[0].id
    const idea = ideas.ideas[0]
    const conversationId = idea.conversationIds[0]
    const convReply = await window.api.conversations.request({ action: 'read', conversationId })
    if (!convReply.ok || !convReply.conversation) throw Error('Cannot read conversation')
    const turn = convReply.conversation.turns.find((t) => t.status === 'completed')!
    const evidenceSource = {
      conversationId,
      turnId: turn.id,
      messageId: turn.messages[0].id
    }
    const attach = await window.api.ideas.request({
      action: 'attach',
      ideaId: idea.id,
      projectId
    })
    if (!attach.ok) throw Error(attach.error)
    const historyReqId = crypto.randomUUID()
    const emailReqId = crypto.randomUUID()
    const historyCriterionId = crypto.randomUUID()
    const emailCriterionId = crypto.randomUUID()
    const saveRev1 = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: null,
      content: {
        problem: 'Users need a daily briefing',
        intendedBehavior: 'Show usage history and send email alerts',
        constraints: 'Keep storage local',
        nonGoals: 'No cloud sync',
        requirements: [
          {
            id: historyReqId,
            number: 1,
            text: 'Keep 30 days of history',
            acceptanceCriteria: [
              { id: historyCriterionId, number: 1, text: 'History shows 30 days', sources: [] }
            ],
            sources: [],
            decisionIds: [],
            questionIds: []
          },
          {
            id: emailReqId,
            number: 2,
            text: 'Send email alerts',
            acceptanceCriteria: [
              { id: emailCriterionId, number: 2, text: 'Daily email alert is sent', sources: [] }
            ],
            sources: [],
            decisionIds: [],
            questionIds: []
          }
        ],
        decisionIds: [],
        sources: []
      }
    })
    if (!saveRev1.ok) throw Error(saveRev1.error)
    const rev1 = saveRev1.revision
    const reviewRev1 = await window.api.ideas.request({
      action: 'reviewSpecification',
      ideaId: idea.id,
      revisionId: rev1.id
    })
    if (!reviewRev1.ok) throw Error(reviewRev1.error)
    const saveBreakdown = await window.api.ideas.request({
      action: 'saveBreakdown',
      ideaId: idea.id,
      revisionId: rev1.id,
      baseBreakdownId: null,
      content: {
        tickets: [
          {
            id: crypto.randomUUID(),
            title: 'Usage history',
            objective: 'Retain 30 days of history',
            exclusions: 'No email alerts',
            acceptanceCriteria: ['History shows 30 days'],
            requirementIds: [historyReqId],
            decisionIds: [],
            blockers: []
          },
          {
            id: crypto.randomUUID(),
            title: 'Email alerts',
            objective: 'Deliver email alerts',
            exclusions: 'No usage history',
            acceptanceCriteria: ['Daily email alert is sent'],
            requirementIds: [emailReqId],
            decisionIds: [],
            blockers: []
          }
        ],
        deferrals: []
      }
    })
    if (!saveBreakdown.ok) throw Error(saveBreakdown.error)
    const afterBreakdown = await window.api.ideas.request({ action: 'state' })
    if (!afterBreakdown.ok) throw Error(afterBreakdown.error)
    const breakdownId = afterBreakdown.ideas[0].breakdowns!.at(-1)!.id
    const reviewBreakdown = await window.api.ideas.request({
      action: 'reviewBreakdown',
      ideaId: idea.id,
      breakdownId
    })
    if (!reviewBreakdown.ok) throw Error(reviewBreakdown.error)
    const batch = await window.api.ideas.request({
      action: 'createBatch',
      ideaId: idea.id,
      breakdownId,
      conversationId
    })
    if (!batch.ok) throw Error(batch.error)
    const afterBatch = await window.api.projects.request({ action: 'state' })
    if (!afterBatch.ok) throw Error(afterBatch.error)
    const historyItem = afterBatch.workItems.find((item) => item.name === 'Usage history')!
    const emailItem = afterBatch.workItems.find((item) => item.name === 'Email alerts')!
    const manual = await window.api.projects.request({
      action: 'editWorkItem',
      workItemId: historyItem.id,
      name: historyItem.name,
      description: historyItem.description,
      assistanceMode: false,
      base: {
        name: historyItem.name,
        description: historyItem.description,
        assistanceMode: historyItem.assistanceMode
      }
    })
    if (!manual.ok) throw Error(manual.error)
    const complete = await window.api.projects.request({
      action: 'moveWorkItem',
      workItemId: historyItem.id,
      lifecycleState: 'completed',
      itemOrder: { draft: [emailItem.id], completed: [historyItem.id] }
    })
    if (!complete.ok) throw Error(complete.error)
    return {
      ideaId: idea.id,
      rev1Id: rev1.id,
      historyReqId,
      emailReqId,
      historyCriterionId,
      emailCriterionId,
      evidenceSource
    }
  })

  await openIdeaSpecification()

  // Revision 2: 30 days -> 90 days of history; email item stays unchanged; completed item stays Delivered
  const rev2Id = await page.evaluate(
    async ({ ideaId, rev1Id, historyReqId, emailReqId, historyCriterionId, emailCriterionId }) => {
      const save = await window.api.ideas.request({
        action: 'saveSpecification',
        ideaId,
        baseRevisionId: rev1Id,
        content: {
          problem: 'Users need a daily briefing',
          intendedBehavior: 'Show usage history and send email alerts',
          constraints: 'Keep storage local',
          nonGoals: 'No cloud sync',
          requirements: [
            {
              id: historyReqId,
              number: 1,
              text: 'Keep 90 days of history',
              acceptanceCriteria: [
                { id: historyCriterionId, number: 1, text: 'History shows 90 days', sources: [] }
              ],
              sources: [],
              decisionIds: [],
              questionIds: []
            },
            {
              id: emailReqId,
              number: 2,
              text: 'Send email alerts',
              acceptanceCriteria: [
                { id: emailCriterionId, number: 2, text: 'Daily email alert is sent', sources: [] }
              ],
              sources: [],
              decisionIds: [],
              questionIds: []
            }
          ],
          decisionIds: [],
          sources: []
        }
      })
      if (!save.ok) throw Error(save.error)
      const review = await window.api.ideas.request({
        action: 'reviewSpecification',
        ideaId,
        revisionId: save.revision.id
      })
      if (!review.ok) throw Error(review.error)
      return save.revision.id
    },
    setup
  )

  const historyCard = page.getByRole('article', { name: 'Accepted work item: Usage history' })
  const emailCard = page.getByRole('article', { name: 'Accepted work item: Email alerts' })
  await expect(historyCard.getByText('Scope changed', { exact: true }).first()).toBeVisible()
  await expect(historyCard.getByText('Delivered · completed', { exact: true })).toBeVisible()
  await expect(
    historyCard.getByText('Accepted under revision 1. Revision 2 asks for more.', { exact: true })
  ).toBeVisible()
  await expect(historyCard).toContainText('Keep 30 days of history')
  await expect(historyCard).toContainText('Keep 90 days of history')
  await expect(emailCard.getByText('Unchanged', { exact: true })).toBeVisible()
  await page
    .getByRole('heading', { name: 'Accepted work', exact: true })
    .evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/accepted-work.png') })

  // Open read-only snapshot from accepted versions
  await historyCard.getByRole('button', { name: 'Specification rev 1', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Specification revision 1', exact: true })
  await expect(modal).toContainText('Read-only snapshot')
  await expect(modal).toContainText('Keep 30 days of history')
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)

  // Revision 3: evidence-only link added to email + new uncovered timezone requirement
  const rev3Id = await page.evaluate(
    async ({
      ideaId,
      rev2Id,
      historyReqId,
      emailReqId,
      historyCriterionId,
      emailCriterionId,
      evidenceSource
    }) => {
      const save = await window.api.ideas.request({
        action: 'saveSpecification',
        ideaId,
        baseRevisionId: rev2Id,
        content: {
          problem: 'Users need a daily briefing',
          intendedBehavior: 'Show usage history and send email alerts',
          constraints: 'Keep storage local',
          nonGoals: 'No cloud sync',
          requirements: [
            {
              id: historyReqId,
              number: 1,
              text: 'Keep 90 days of history',
              acceptanceCriteria: [
                { id: historyCriterionId, number: 1, text: 'History shows 90 days', sources: [] }
              ],
              sources: [],
              decisionIds: [],
              questionIds: []
            },
            {
              id: emailReqId,
              number: 2,
              text: 'Send email alerts',
              acceptanceCriteria: [
                { id: emailCriterionId, number: 2, text: 'Daily email alert is sent', sources: [] }
              ],
              sources: [evidenceSource],
              decisionIds: [],
              questionIds: []
            },
            {
              id: crypto.randomUUID(),
              number: 3,
              text: 'Support timezone preference',
              acceptanceCriteria: [
                {
                  id: crypto.randomUUID(),
                  number: 3,
                  text: 'Briefing times follow chosen timezone',
                  sources: []
                }
              ],
              sources: [],
              decisionIds: [],
              questionIds: []
            }
          ],
          decisionIds: [],
          sources: []
        }
      })
      if (!save.ok) throw Error(save.error)
      const review = await window.api.ideas.request({
        action: 'reviewSpecification',
        ideaId,
        revisionId: save.revision.id
      })
      if (!review.ok) throw Error(review.error)
      return save.revision.id
    },
    { ...setup, rev2Id }
  )

  await expect(
    emailCard.getByText('Wording or evidence only', { exact: true }).first()
  ).toBeVisible()
  const newScope = page.getByRole('region', { name: 'New scope without work', exact: true })
  await expect(newScope).toBeVisible()
  await expect(newScope).toContainText('Support timezone preference')

  // Revision 4: remove the email requirement
  await page.evaluate(
    async ({ ideaId, rev3Id, historyReqId, historyCriterionId }) => {
      const save = await window.api.ideas.request({
        action: 'saveSpecification',
        ideaId,
        baseRevisionId: rev3Id,
        content: {
          problem: 'Users need a daily briefing',
          intendedBehavior: 'Show usage history',
          constraints: 'Keep storage local',
          nonGoals: 'No cloud sync',
          requirements: [
            {
              id: historyReqId,
              number: 1,
              text: 'Keep 90 days of history',
              acceptanceCriteria: [
                { id: historyCriterionId, number: 1, text: 'History shows 90 days', sources: [] }
              ],
              sources: [],
              decisionIds: [],
              questionIds: []
            }
          ],
          decisionIds: [],
          sources: []
        }
      })
      if (!save.ok) throw Error(save.error)
      const review = await window.api.ideas.request({
        action: 'reviewSpecification',
        ideaId,
        revisionId: save.revision.id
      })
      if (!review.ok) throw Error(review.error)
    },
    { ...setup, rev3Id }
  )

  await expect(emailCard.getByText('Reference removed', { exact: true }).first()).toBeVisible()
  await expect(emailCard.getByRole('alert')).toContainText('Send email alerts')
  await expect(
    emailCard.getByRole('button', { name: 'Review new breakdown', exact: true })
  ).toBeVisible()
  const finalItems = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw Error(state.error)
    return state.workItems
  })
  expect(finalItems.map((item) => item.name)).toEqual(['Usage history', 'Email alerts'])
  expect(
    finalItems.find((item) => item.name === 'Email alerts')?.executionInput?.requirements[0].text
  ).toBe('Send email alerts')
})

test('capture dialog saves above Payments, restores focus without provider calls, and supports Save & discuss', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const sidebarIdeas = page.getByRole('region', { name: 'Ideas', exact: true })

  // Before any Project exists: verify hint, initial focus, validation, and draft retention on close.
  await sidebarIdeas.getByRole('button', { name: 'New Idea', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New Idea', exact: true })
  const description = dialog.getByRole('textbox', { name: 'What’s your idea?', exact: true })
  await expect(description).toBeFocused()
  await expect(description).toHaveAttribute(
    'placeholder',
    'Describe a problem, feature, question or anything you’d like to explore.'
  )
  await expect(
    dialog.getByText('Personal — no Project attached. You can attach or create a Project later.', {
      exact: true
    })
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Save Idea', exact: true }).click()
  await expect(dialog.getByText('Describe your idea before saving.', { exact: true })).toBeVisible()
  await expect(description).toBeFocused()
  await description.fill('Compare provider usage')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Open Payments, focus inside it, reopen capture (text retained), and save as Personal.
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  const projectDialog = page.getByRole('dialog', { name: 'New Project', exact: true })
  await projectDialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Payments')
  await projectDialog.getByRole('textbox', { name: 'Local repository folder' }).fill(process.cwd())
  await projectDialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'Payments', exact: true })
    .dblclick()
  const paymentsPanel = page.getByRole('tabpanel', { name: 'Payments', exact: true })
  const editProject = paymentsPanel.getByRole('button', { name: 'Edit project', exact: true })
  await editProject.focus()
  await expect(editProject).toBeFocused()

  await sidebarIdeas.getByRole('button', { name: 'New Idea', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(description).toHaveValue('Compare provider usage')
  await dialog.getByRole('button', { name: 'Save Idea', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  // Focus is back in Payments, toast offers Open, and Personal Idea exists with no Turns started.
  await expect(paymentsPanel).toBeVisible()
  await expect(editProject).toBeFocused()
  const toast = page.getByRole('status').filter({ hasText: 'Idea saved' })
  await expect(toast).toBeVisible()
  const saved = await page.evaluate(async () => {
    const ideas = await window.api.ideas.request({ action: 'state' })
    if (!ideas.ok) throw new Error(ideas.error)
    const idea = ideas.ideas[0]
    const conversation = await window.api.conversations.request({
      action: 'read',
      conversationId: idea.conversationIds[0]
    })
    return { idea, turns: conversation.ok ? conversation.conversation?.turns.length : -1 }
  })
  expect(saved.idea).toMatchObject({ objective: 'Compare provider usage', projectId: null })
  expect(saved.turns).toBe(0)

  await toast.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Compare provider usage', exact: true })
  ).toBeVisible()

  // From IdeasView New Idea button, Save & discuss opens permanent tab with focused empty composer.
  await openIdeas()
  await page.getByRole('main').getByRole('button', { name: 'New Idea', exact: true }).click()
  await expect(description).toHaveValue('')
  await description.fill('Investigate billing latency')
  await dialog.getByRole('button', { name: 'Add a title', exact: true }).click()
  const titleInput = dialog.getByRole('textbox', { name: 'Title', exact: true })
  await expect(titleInput).toBeFocused()
  await titleInput.fill('Billing latency')
  await dialog.getByRole('button', { name: 'Save & discuss', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  const ideaTab = page.getByRole('tab', { name: 'Billing latency', exact: true })
  await expect(ideaTab).toBeVisible()
  await expect(ideaTab).not.toHaveAttribute('data-temporary', 'true')
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await expect(right.getByText('Investigate billing latency', { exact: true })).toBeVisible()
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(composer).toBeFocused()
  await expect(composer).toHaveText('')
  const discussed = await page.evaluate(async () => {
    const ideas = await window.api.ideas.request({ action: 'state' })
    if (!ideas.ok) throw new Error(ideas.error)
    const idea = ideas.ideas.find((entry) => entry.title === 'Billing latency')!
    const conversation = await window.api.conversations.request({
      action: 'read',
      conversationId: idea.conversationIds[0]
    })
    return conversation.ok ? conversation.conversation?.turns.length : -1
  })
  expect(discussed).toBe(0)
})

test('capture dialog recovers from an unavailable Project and retries a lost reply without duplicates', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const repository = join(userData, 'renameable-project')
  const renamed = join(userData, 'renamed-project')
  await mkdir(repository)
  execFileSync('git', ['init', repository], { windowsHide: true })
  await createProject(repository)

  const sidebarIdeas = page.getByRole('region', { name: 'Ideas', exact: true })
  await sidebarIdeas.getByRole('button', { name: 'New Idea', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New Idea', exact: true })
  const description = dialog.getByRole('textbox', { name: 'What’s your idea?', exact: true })
  await description.fill('Handle moved repository')
  await dialog.getByRole('combobox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()

  // Rename the selected Project's folder on disk and try saving.
  await rename(repository, renamed)
  await dialog.getByRole('button', { name: 'Save Idea', exact: true }).click()
  const projectSelect = dialog.getByRole('combobox', { name: 'Project', exact: true })
  await expect(projectSelect).toBeFocused()
  const recovery = dialog.getByRole('group', { name: 'Project recovery', exact: true })
  await expect(
    recovery.getByRole('button', { name: 'Choose another Project', exact: true })
  ).toBeVisible()
  await expect(
    recovery.getByRole('button', { name: 'Save as Personal', exact: true })
  ).toBeVisible()

  await recovery.getByRole('button', { name: 'Choose another Project', exact: true }).click()
  await expect(projectSelect).toBeFocused()
  await expect(page.getByRole('option', { name: 'E2E project', exact: true })).toBeVisible()
  await projectSelect.click()
  await recovery.getByRole('button', { name: 'Save as Personal', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Idea saved' })).toBeVisible()

  // Simulate losing the reply of the first save and pressing Retry: one Idea and one discussion exist.
  await sidebarIdeas.getByRole('button', { name: 'New Idea', exact: true }).click()
  await description.fill('Retry after lost reply')
  await dialog.getByRole('button', { name: 'Add a title', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Title', exact: true }).fill('Idempotent capture')
  await app!.evaluate(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as {
        _invokeHandlers: Map<string, (event: unknown, input: unknown) => Promise<unknown>>
      }
    )._invokeHandlers
    const original = handlers.get('ideas:request')!
    let lostOnce = false
    ipcMain.removeHandler('ideas:request')
    ipcMain.handle('ideas:request', async (event, input: { action?: string }) => {
      const reply = await original(event, input)
      if (input?.action === 'create' && !lostOnce) {
        lostOnce = true
        await new Promise((resolve) => setTimeout(resolve, 250))
        throw new Error('Reply lost in transit')
      }
      return reply
    })
  })
  const saveButton = dialog.getByRole('button', { name: 'Save Idea', exact: true })
  const discussButton = dialog.getByRole('button', { name: 'Save & discuss', exact: true })
  await saveButton.click()
  await expect(saveButton).toBeDisabled()
  await expect(discussButton).toBeDisabled()

  const retryButton = dialog.getByRole('button', { name: 'Retry', exact: true })
  await expect(retryButton).toBeVisible()
  await expect(description).toHaveValue('Retry after lost reply')
  await expect(dialog.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
    'Idempotent capture'
  )
  await retryButton.click()
  await expect(dialog).toHaveCount(0)

  const afterRetry = await page.evaluate(async () => {
    const ideas = await window.api.ideas.request({ action: 'state' })
    if (!ideas.ok) throw new Error(ideas.error)
    const matching = ideas.ideas.filter((idea) => idea.title === 'Idempotent capture')
    return {
      count: matching.length,
      discussions: matching[0]?.conversationIds.length ?? 0
    }
  })
  expect(afterRetry).toEqual({ count: 1, discussions: 1 })
})

test('inline question answers keep drafts across restart, expand to Markdown, and advance with Save & next', async () => {
  test.setTimeout(60_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Answer open questions in place', 'Inline answer workflow')
  await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const ideaId = state.ideas[0].id
    for (const text of ['First question?', 'Second question?', 'Third question?']) {
      const reply = await window.api.ideas.request({
        action: 'addQuestion',
        ideaId,
        text,
        blocking: false
      })
      if (!reply.ok) throw new Error(reply.error)
    }
  })

  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const firstQuestion = right.locator('details').filter({ hasText: 'First question?' })

  await firstQuestion.locator('summary').click()
  await expect(firstQuestion.getByRole('button', { name: 'Answer', exact: true })).toBeVisible()
  await expect(firstQuestion.getByRole('button', { name: 'Edit answer', exact: true })).toHaveCount(
    0
  )
  await firstQuestion.getByRole('button', { name: 'Answer', exact: true }).click()
  const firstInput = firstQuestion.getByRole('textbox', { name: 'Human answer', exact: true })
  await expect(firstInput).toBeFocused()
  await firstInput.fill('Half-written answer')
  await expect(firstQuestion.locator('summary')).toContainText('Draft answer')

  // Expand shares the same text in a larger Markdown editor with preview.
  await firstQuestion.getByRole('button', { name: 'Expand', exact: true }).click()
  const expandedDialog = page.getByRole('dialog', { name: 'First question?', exact: true })
  const expandedInput = expandedDialog.getByRole('textbox', { name: 'Human answer', exact: true })
  await expect(expandedInput).toHaveValue('Half-written answer')
  await expandedInput.fill('Half-written **markdown**')
  await expandedDialog.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(expandedDialog.locator('strong', { hasText: 'markdown' })).toBeVisible()
  await expandedDialog.getByRole('button', { name: 'Collapse', exact: true }).click()
  await expect(expandedDialog).toHaveCount(0)
  await expect(firstInput).toHaveValue('Half-written **markdown**')

  // Escape leaves the field and keeps the draft across restart while the question stays open.
  await firstInput.press('Escape')
  await expect(firstInput).toHaveCount(0)
  await expect(firstQuestion.getByText('Half-written **markdown**', { exact: true })).toBeVisible()
  await closeApp()
  await launchApp()

  const restoredRight = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const restoredFirst = restoredRight.locator('details').filter({ hasText: 'First question?' })
  const restoredSecond = restoredRight.locator('details').filter({ hasText: 'Second question?' })
  const restoredThird = restoredRight.locator('details').filter({ hasText: 'Third question?' })
  await expect(restoredFirst.locator('summary')).toContainText('Draft answer')
  await expect(restoredFirst.getByText('Half-written **markdown**', { exact: true })).toBeVisible()
  const beforeSave = await page.evaluate(() => window.api.ideas.request({ action: 'state' }))
  expect(beforeSave.ok && beforeSave.ideas[0].questions[0].answer).toBeNull()

  // Save & next saves the first question and focuses the second open question.
  await restoredFirst.getByRole('button', { name: 'Answer', exact: true }).click()
  await expect(
    restoredFirst.getByRole('textbox', { name: 'Human answer', exact: true })
  ).toHaveValue('Half-written **markdown**')
  await restoredFirst.getByRole('button', { name: 'Save & next', exact: true }).click()
  await expect(
    restoredFirst.getByText('Answer: Half-written **markdown**', { exact: true })
  ).toBeVisible()
  await expect(
    restoredFirst.getByRole('button', { name: 'Edit answer', exact: true })
  ).toBeVisible()

  const secondInput = restoredSecond.getByRole('textbox', { name: 'Human answer', exact: true })
  await expect(secondInput).toBeVisible()
  await expect(secondInput).toBeFocused()

  // A failed Save & next keeps both text and focus on the second question.
  const tooLong = 'x'.repeat(100_001)
  await secondInput.fill(tooLong)
  await restoredSecond.getByRole('button', { name: 'Save & next', exact: true }).click()
  await expect(restoredSecond.getByRole('alert')).toBeVisible()
  await expect(secondInput).toHaveValue(tooLong)
  await expect(secondInput).toBeFocused()
  await expect(
    restoredThird.getByRole('textbox', { name: 'Human answer', exact: true })
  ).toHaveCount(0)

  // Fixing the text and pressing Save & next advances to the third open question.
  await secondInput.fill('Second answer')
  await restoredSecond.getByRole('button', { name: 'Save & next', exact: true }).click()
  await expect(restoredSecond.getByText('Answer: Second answer', { exact: true })).toBeVisible()
  const thirdInput = restoredThird.getByRole('textbox', { name: 'Human answer', exact: true })
  await expect(thirdInput).toBeVisible()
  await expect(thirdInput).toBeFocused()

  // Ctrl+Enter (Cmd+Enter on macOS) saves the third answer.
  await thirdInput.fill('Third answer')
  await thirdInput.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter')
  await expect(restoredThird.getByText('Answer: Third answer', { exact: true })).toBeVisible()
  await expect(thirdInput).toHaveCount(0)
})

test('suggested answers offer Confirm, Edit with evidence, Dismiss, protect typing on late extraction, and show concurrent answers', async () => {
  test.setTimeout(60_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Review suggested answers safely', 'Suggested and concurrent answers')
  const ids = await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const ideaId = state.ideas[0].id
    for (const text of ['Dismiss this format?', 'Edit this format?', 'Write while extracting?']) {
      const reply = await window.api.ideas.request({
        action: 'addQuestion',
        ideaId,
        text,
        blocking: false
      })
      if (!reply.ok) throw new Error(reply.error)
    }
    const updated = await window.api.ideas.request({ action: 'state' })
    if (!updated.ok) throw new Error(updated.error)
    return { ideaId, questionIds: updated.ideas[0].questions.map(({ id }) => id) }
  })

  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const dismissQ = right.locator('details').filter({ hasText: 'Dismiss this format?' })
  const editQ = right.locator('details').filter({ hasText: 'Edit this format?' })
  const liveQ = right.locator('details').filter({ hasText: 'Write while extracting?' })

  // Start writing before extraction completes: late extraction must never overwrite the field.
  await liveQ.locator('summary').click()
  await liveQ.getByRole('button', { name: 'Answer', exact: true }).click()
  const liveInput = liveQ.getByRole('textbox', { name: 'Human answer', exact: true })
  await liveInput.fill('My in-progress answer')

  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Use JSON for storage')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(liveQ.getByRole('region', { name: 'Suggested answer', exact: true })).toBeVisible()
  await expect(liveInput).toHaveValue('My in-progress answer')
  await expect(liveQ.locator('blockquote')).toContainText('Use JSON for storage')

  // Answering the same question elsewhere shows both texts before saving.
  await page.evaluate(
    async ({ ideaId, questionId }) => {
      const reply = await window.api.ideas.request({
        action: 'answer',
        ideaId,
        questionId,
        answer: 'Answered in another window',
        expectedAnswer: null
      })
      if (!reply.ok) throw new Error(reply.error)
    },
    { ideaId: ids.ideaId, questionId: ids.questionIds[2] }
  )
  await expect(liveQ.getByRole('alert')).toContainText('Answered in another window')
  await expect(liveQ.getByRole('alert')).toContainText('My in-progress answer')
  await liveQ.getByRole('button', { name: 'Save my answer', exact: true }).click()
  await expect(liveQ.getByText('Answer: My in-progress answer', { exact: true })).toBeVisible()

  // Dismissed answer hides immediately and does not return after refresh without new evidence.
  await dismissQ.locator('summary').click()
  const dismissSuggestion = dismissQ.getByRole('region', { name: 'Suggested answer', exact: true })
  await expect(dismissSuggestion.locator('blockquote')).toContainText('Use JSON for storage')
  await dismissSuggestion.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await expect(dismissSuggestion).toHaveCount(0)
  await right.getByRole('button', { name: 'Extract new suggestions', exact: true }).click()
  await expect(right.getByText('Reading discussion…', { exact: true })).toHaveCount(0)
  await expect(dismissSuggestion).toHaveCount(0)

  // Edit answer on a suggested answer puts text and evidence into the inline field without answering yet.
  await editQ.locator('summary').click()
  const editSuggestion = editQ.getByRole('region', { name: 'Suggested answer', exact: true })
  await editSuggestion.getByRole('button', { name: 'Edit answer', exact: true }).click()
  const editInput = editQ.getByRole('textbox', { name: 'Human answer', exact: true })
  await expect(editInput).toHaveValue('JSON')
  await expect(editQ.getByText('Evidence from your messages', { exact: true })).toBeVisible()
  await editInput.fill('JSON with schema')
  await editQ.getByRole('button', { name: 'Save answer', exact: true }).click()
  await expect(editQ.getByText('Answer: JSON with schema', { exact: true })).toBeVisible()
})

test('failed or interrupted extraction keeps suggestions, edits, selection, and old model labels across restarts', async () => {
  test.setTimeout(90_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Retain suggestions across errors', 'Keep suggestions')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Initial 20 suggestions')
  await page.getByRole('button', { name: 'Send', exact: true }).click()

  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await right.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await expect(right.getByRole('group', { name: 'Suggestion 20', exact: true })).toBeVisible()
  await expect(right.getByRole('status', { name: 'Suggestion status', exact: true })).toContainText(
    'Codex · Fake Model · 0 messages not analyzed'
  )

  // Send a message while reviewing: the 20 suggestions stay visible during active discussion and after failure.
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Follow-up 1')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(right.getByRole('group', { name: 'Suggestion 20', exact: true })).toBeVisible()
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await expect(messages.getByText('Retained response', { exact: true })).toHaveCount(2)
  await expect(right.getByRole('alert')).toBeVisible()
  await expect(right.getByRole('group', { name: 'Suggestion 20', exact: true })).toBeVisible()

  // Add three more exchanges so eight new messages await analysis, with the last triggering slow extraction.
  await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const conversationId = state.ideas[0].conversationIds[0]
    const sendAndWait = async (prompt: string): Promise<void> => {
      const sent = await window.api.conversations.request({
        action: 'send',
        conversationId,
        prompt
      })
      if (!sent.ok) throw new Error(sent.error)
      for (;;) {
        const read = await window.api.conversations.request({ action: 'read', conversationId })
        if (read.ok && read.conversation?.status === 'completed') break
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    await sendAndWait('Follow-up 2')
    await sendAndWait('Follow-up 3')
    await sendAndWait('INTERRUPT_EXTRACT')
  })

  // Interrupt the running extraction: all 20 suggestions remain and status says 8 messages.
  const cancelButton = right.getByRole('button', { name: 'Cancel extraction', exact: true })
  await expect(cancelButton).toBeVisible()
  await cancelButton.click()
  const alert = right.getByRole('alert')
  await expect(alert).toBeVisible()
  await expect(alert.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  await expect(alert.getByRole('button', { name: 'Change model', exact: true })).toBeVisible()
  await expect(alert.getByRole('button', { name: 'Continue reviewing', exact: true })).toBeVisible()
  await expect(right.locator('[data-suggestion-id]')).toHaveCount(20)
  await expect(right.getByRole('status', { name: 'Suggestion status', exact: true })).toContainText(
    '8 messages not analyzed · Older than discussion'
  )

  // Continue reviewing hides the error alert while keeping all 20 suggestions intact.
  await alert.getByRole('button', { name: 'Continue reviewing', exact: true }).click()
  await expect(alert).toHaveCount(0)
  await expect(right.locator('[data-suggestion-id]')).toHaveCount(20)

  // Settle Suggestion 1, then select and start editing Suggestion 3 before restarting.
  const first = right.getByRole('group', { name: 'Suggestion 1', exact: true })
  await first.getByRole('button', { name: 'Keep finding', exact: true }).click()
  await expect(first).toHaveCount(0)

  const third = right.getByRole('group', { name: 'Suggestion 3', exact: true })
  await third.getByRole('button', { name: 'Edit suggested finding', exact: true }).click()
  await third
    .getByRole('textbox', { name: 'Edit suggested finding', exact: true })
    .fill('Suggestion 3 (draft edit)')

  // Wait for tab draft settle, then restart the app.
  await page.waitForTimeout(400)
  await closeApp()
  await launchApp()

  const restoredRight = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await restoredRight.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const restoredThird = restoredRight.getByRole('group', { name: 'Suggestion 3', exact: true })
  await expect(restoredThird).toHaveAttribute('aria-current', 'true')
  await expect(
    restoredThird.getByRole('textbox', { name: 'Edit suggested finding', exact: true })
  ).toHaveValue('Suggestion 3 (draft edit)')
  await expect(
    restoredRight.getByRole('status', { name: 'Suggestion status', exact: true })
  ).toContainText('8 messages not analyzed · Older than discussion')

  // Switch model to Text Only: old suggestions immediately name Fake Model.
  await restoredRight.getByRole('combobox', { name: 'Model Target', exact: true }).click()
  await page.getByRole('option', { name: /Text Only/ }).click()
  await expect(restoredThird).toContainText('From Fake Model')

  // Extract new suggestions with the new model: incremental merge keeps edits, settled Suggestion 1 does not return, and old results still name Fake Model.
  await restoredRight.getByRole('button', { name: 'Extract new suggestions', exact: true }).click()
  await expect(
    restoredRight.getByRole('group', { name: 'New from second model', exact: true })
  ).toBeVisible()
  await expect(restoredRight.getByRole('group', { name: 'Suggestion 1', exact: true })).toHaveCount(
    0
  )
  await expect(
    restoredThird.getByRole('textbox', { name: 'Edit suggested finding', exact: true })
  ).toHaveValue('Suggestion 3 (draft edit)')
  await expect(restoredThird).toContainText('From Fake Model')
  await expect(
    restoredRight.getByRole('status', { name: 'Suggestion status', exact: true })
  ).toContainText('Codex · Text Only · 0 messages not analyzed')

  // Reanalyze everything menu item merges full reanalysis without returning settled Suggestion 1.
  await restoredRight.getByRole('button', { name: 'More extraction actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Reanalyze everything', exact: true }).click()
  await expect(
    restoredRight.getByRole('group', { name: 'Full reanalysis result', exact: true })
  ).toBeVisible()
  await expect(restoredRight.getByRole('group', { name: 'Suggestion 1', exact: true })).toHaveCount(
    0
  )
})

test('an Idea shows which commit its next message, its Turns and its findings read', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  const repository = await createRepository({ 'a.txt': 'a', 'b.txt': 'b' })
  git(repository, 'switch', '-c', 'dev')
  const commit = git(repository, 'rev-parse', 'HEAD')
  await createProject(repository)
  await createIdea('Read the login', 'Research baseline')

  const next = page.getByRole('group', { name: 'The next message reads', exact: true })
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })

  await expect(next).toHaveText('Without repository')
  await sendMessage('Before a repository')
  await expect(messages.getByText('Retained response', { exact: true })).toHaveCount(1)
  await saveLatestFinding('Personal finding')

  await attachProjectToIdea()
  const clean = `dev · ${commit.slice(0, 7)} · no uncommitted files · live files`
  await expect(next).toHaveText(clean)

  await writeFile(join(repository, 'a.txt'), 'edited')
  await writeFile(join(repository, 'b.txt'), 'edited')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const read = `dev · ${commit.slice(0, 7)} · 2 uncommitted files · live files`
  await expect(next).toHaveText(read)

  await sendMessage('With a repository')
  await expect(messages.getByText('Retained response', { exact: true })).toHaveCount(2)
  await saveLatestFinding('Repository finding')
  await expect(right.getByText(/· Without repository$/).first()).toBeVisible()
  await expect(right.getByText(new RegExp(` · repository · ${read}$`)).first()).toBeVisible()
  await right.getByRole('button', { name: 'Copy full commit', exact: true }).first().click()
  await expect.poll(() => app!.evaluate(({ clipboard }) => clipboard.readText())).toBe(commit)

  await sendMessage('STREAM_PROBE')
  await expect(messages.getByText('First', { exact: true })).toBeVisible()
  git(repository, 'commit', '--all', '--message', 'While the agent reads')
  await expect(messages.getByText(`${read} · changed during research`)).toBeVisible()
  await expect(next).toContainText('no uncommitted files')
})

const agentAnswer = [
  'Keep logs for 30 days. Delete older logs every night.',
  '',
  '| Level | Days |',
  '| --- | --- |',
  '| Error | 90 |',
  '| Debug | 7 |',
  '| Trace | 1 |',
  '',
  'Ask before\nkeeping more.'
].join('\n')

/** Discusses log retention until the agent answered with two sentences and a table. */
async function discussLogs(): Promise<{ messages: Locator; answer: Locator }> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await createIdea('Choose how long logs are kept', 'Log retention')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  // The message box would reformat the table.
  await page.evaluate(async (prompt) => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const sent = await window.api.conversations.request({
      action: 'send',
      conversationId: state.ideas[0].conversationIds[0],
      prompt
    })
    if (!sent.ok) throw new Error(sent.error)
  }, `PLAN_RESPONSE:${agentAnswer}`)
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  const answer = messages.getByRole('group', { name: 'Message of the agent', exact: true })
  await expect(answer.getByRole('table')).toBeVisible()
  return { messages, answer }
}

/** Selects text from one element to another, as dragging over it would. */
async function selectText(
  from: Locator,
  start: string,
  to: Locator = from,
  end: string = start
): Promise<void> {
  await from.evaluate(
    (first, { last, start, end }) => {
      const find = (root: Node, text: string): [Node, number] => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const index = walker.currentNode.textContent!.indexOf(text)
          if (index >= 0) return [walker.currentNode, index]
        }
        throw new Error(`Cannot find ${text}`)
      }
      const [endNode, endIndex] = find(last!, end)
      getSelection()!.setBaseAndExtent(...find(first, start), endNode, endIndex + end.length)
    },
    { last: await to.elementHandle(), start, end }
  )
}

async function savedIdea(): Promise<Idea> {
  return page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return state.ideas[0]
  })
}

/** The lines of copied Markdown without the padding of table cells. */
const readClipboardRows = async (): Promise<string[]> =>
  (await readClipboard()).split('\n').map((row) => row.replace(/[\s-]+/g, ''))

const readClipboard = (): Promise<string> => app!.evaluate(({ clipboard }) => clipboard.readText())

test('every completed Idea message records decisions, findings and questions and copies its link', async () => {
  const { messages, answer } = await discussLogs()
  const messageOf = (name: string): Locator =>
    messages.locator('.group').filter({ has: page.getByRole('group', { name, exact: true }) })
  const agent = messageOf('Message of the agent')
  const user = messageOf('Your message')
  const labels = ['Record decision', 'Save finding', 'Track question', 'Copy link to message']
  for (const message of [user, agent])
    for (const name of labels)
      await expect(message.getByRole('button', { name, exact: true })).toBeVisible()
  await user.hover()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/message-actions.png') })

  await agent.getByRole('button', { name: 'Record decision', exact: true }).click()
  const decision = page.getByRole('dialog', { name: 'Record decision', exact: true })
  await expect(decision).toContainText('Proposed by the agent')
  await expect(decision.getByRole('textbox', { name: 'Decision', exact: true })).toHaveValue(
    agentAnswer
  )
  expect((await savedIdea()).findings).toEqual([])
  await page.keyboard.press('Escape')
  await expect(decision).toHaveCount(0)
  expect((await savedIdea()).findings).toEqual([])

  await user.getByRole('button', { name: 'Record decision', exact: true }).click()
  await expect(decision).toContainText('From your own message')
  await decision.getByRole('textbox', { name: 'Decision', exact: true }).fill('Keep logs')
  await decision.getByRole('button', { name: 'Record decision', exact: true }).click()
  await expect(decision).toHaveCount(0)
  expect((await savedIdea()).findings).toMatchObject([{ text: 'Keep logs', status: 'adopted' }])

  await agent.getByRole('button', { name: 'Save finding', exact: true }).click()
  const finding = page.getByRole('dialog', { name: 'Save a finding', exact: true })
  await finding.getByRole('button', { name: 'Save finding', exact: true }).click()
  await expect(finding).toHaveCount(0)
  expect((await savedIdea()).findings[1]).toMatchObject({ text: agentAnswer, status: 'proposed' })

  await agent.getByRole('button', { name: 'Track question', exact: true }).click()
  const question = page.getByRole('dialog', { name: 'Track question', exact: true })
  await expect(
    question.getByRole('checkbox', { name: 'Blocks specification review' })
  ).not.toBeChecked()
  await question.getByRole('textbox', { name: 'Question', exact: true }).fill('Why 90 days?')
  await question.getByRole('button', { name: 'Track question', exact: true }).click()
  await expect(question).toHaveCount(0)
  expect((await savedIdea()).questions).toMatchObject([{ text: 'Why 90 days?', blocking: false }])
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await right.locator('summary').filter({ hasText: 'Why 90 days?' }).click()
  await right.getByRole('button', { name: /^Log retention: Keep logs for 30 days/ }).click()
  await expect(page.locator('[data-place-highlight]')).toContainText('Delete older logs')

  await user.getByRole('button', { name: 'Copy link to message', exact: true }).click()
  await expect.poll(readClipboard).toMatch(/^cubit:\/\/message\//)
  await sendMessage(`See ${await readClipboard()}`)
  const link = messages.getByRole('link', { name: 'Linked message', exact: true })
  await expect(page.locator('[data-place-highlight]')).toHaveCount(0)
  await link.click()
  await expect(page.locator('[data-place-highlight]')).toContainText('PLAN_RESPONSE')

  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Archive Idea', exact: true }).click()
  await expect(messages.getByRole('button', { name: 'Record decision', exact: true })).toHaveCount(
    0
  )
  await expect(messages.getByRole('button', { name: 'Track question', exact: true })).toHaveCount(0)
  await expect(
    agent.first().getByRole('button', { name: 'Copy link to message', exact: true })
  ).toBeVisible()
  await answer.first().scrollIntoViewIfNeeded()
  await selectText(answer.first(), 'Keep logs for 30 days.')
  const toolbar = page.getByRole('group', { name: 'Selected text actions', exact: true })
  await expect(toolbar.getByRole('button')).toHaveCount(3)
})

test('selected text of an Idea message becomes a decision or Markdown', async () => {
  const { messages, answer } = await discussLogs()
  const toolbar = page.getByRole('group', { name: 'Selected text actions', exact: true })
  await selectText(answer, 'Delete older logs every night.')
  await expect(toolbar).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/selection-actions.png') })
  await toolbar.getByRole('button', { name: 'Record decision', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Record decision', exact: true })
  const text = dialog.getByRole('textbox', { name: 'Decision', exact: true })
  await expect(text).toHaveValue('Delete older logs every night.')
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/record-decision.png'),
    animations: 'disabled'
  })
  expect((await savedIdea()).findings).toEqual([])
  await dialog.getByRole('button', { name: 'Record decision', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect((await savedIdea()).findings).toMatchObject([
    {
      text: 'Delete older logs every night.',
      passage: 'Delete older logs every night.',
      status: 'adopted'
    }
  ])
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await expect(right.getByText('Delete older logs every night.', { exact: true })).toBeVisible()
  await right.getByRole('button', { name: /^Log retention: Keep logs for 30 days/ }).click()
  await expect(page.locator('[data-place-highlight]')).toContainText('Delete older logs')

  const table = answer.getByRole('table')
  await selectText(table, 'Error', table, '7')
  await toolbar.getByRole('button', { name: 'Copy as Markdown', exact: true }).click()
  await expect.poll(readClipboardRows).toEqual(['|Level|Days|', '|||', '|Error|90|', '|Debug|7|'])

  await selectText(table, 'Debug', table, '7')
  await toolbar.getByRole('button', { name: 'Copy as Markdown', exact: true }).click()
  await expect.poll(readClipboardRows).toEqual(['|Level|Days|', '|||', '|Debug|7|'])

  await selectText(table, 'Error', table, '90')
  await toolbar.getByRole('button', { name: 'Copy as Markdown', exact: true }).click()
  await expect.poll(readClipboardRows).toEqual(['|Level|Days|', '|||', '|Error|90|'])

  await selectText(table, 'Error')
  await toolbar.getByRole('button', { name: 'Copy as Markdown', exact: true }).click()
  await expect.poll(readClipboard).toBe('Error')

  await selectText(
    messages.getByRole('group', { name: 'Your message', exact: true }),
    'Delete older',
    answer,
    'for 30 days.'
  )
  await expect(toolbar).toContainText('Select text in one message')
  for (const name of ['Record decision', 'Save finding', 'Track question', 'Copy link to message'])
    await expect(toolbar.getByRole('button', { name, exact: true })).toBeDisabled()
  await answer.focus()
  await page.keyboard.press('Tab')
  await expect(toolbar.getByRole('button', { name: 'Copy', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(readClipboard).toMatch(/^Delete older logs[\s\S]*Keep logs for 30 days\.$/)
  expect(await readClipboard()).not.toContain('Turn completed')
})

test('a sentence of an Idea message is selected and recorded with the keyboard only', async () => {
  const { answer } = await discussLogs()
  const toolbar = page.getByRole('group', { name: 'Selected text actions', exact: true })
  const selected = (): Promise<string> => page.evaluate(() => getSelection()!.toString())
  // Reaches the message from the message box without the pointer.
  await page.getByRole('textbox', { name: 'Message', exact: true }).focus()
  for (let step = 0; step < 20; step++) {
    await page.keyboard.press('Shift+Tab')
    if (await answer.evaluate((element) => element === document.activeElement)) break
  }
  await expect(answer).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(selected).toBe('Ask before keeping more.')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ArrowRight')
  await expect.poll(selected).toBe('Keep logs for 30 days.')
  await page.keyboard.press('ArrowRight')
  await expect.poll(selected).toBe('Delete older logs every night.')
  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(selected).toBe('Delete older logs every night')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(toolbar).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(toolbar.getByRole('button', { name: 'Record decision', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Record decision', exact: true })
  const text = dialog.getByRole('textbox', { name: 'Decision', exact: true })
  await expect(text).toBeFocused()
  await expect(text).toHaveValue('Delete older logs every night.')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(answer).toBeFocused()

  await page.keyboard.press('ArrowRight')
  await expect(toolbar).toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(text).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  expect((await savedIdea()).findings).toHaveLength(1)

  await answer.focus()
  await page.keyboard.press('ArrowRight')
  await expect(toolbar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(toolbar).toHaveCount(0)
  await expect(answer).toBeFocused()
})
