import { execFileSync } from 'node:child_process'
import { mkdir, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import {
  createAndOpenProject,
  createProject,
  editIdeaSpecification,
  openIdeaSpecification,
  openIdeas
} from './support/steps'

async function specificationMenuAction(name: string): Promise<void> {
  await page.getByRole('button', { name: 'Specification actions', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

test('Idea overview organizes tracked and suggested questions and remembers discarded suggestions', async () => {
  await createProject()
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Question controls')
  await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Clarify open questions')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  const tracked = right.locator('summary').filter({ hasText: 'Existing tracked question' })
  expect((await tracked.boundingBox())!.y).toBeLessThan((await blocker.boundingBox())!.y)
  const add = blocker.getByRole('button', { name: 'Track question', exact: true })
  const discard = blocker.getByRole('button', { name: 'Discard suggested question', exact: true })
  expect((await add.boundingBox())!.x).toBeLessThan((await discard.boundingBox())!.x)
  await suggestion.getByRole('button', { name: 'Track question', exact: true }).click()
  await expect(right.locator('summary').filter({ hasText: 'Which theme?' })).toBeVisible()
  await discard.click()
  await expect(blocker).toHaveCount(0)
  await right.getByRole('button', { name: 'Refresh from discussion', exact: true }).click()
  await expect(right.getByText('Reading discussion…', { exact: true })).toHaveCount(0)
  await expect(blocker).toHaveCount(0)
  await page.reload()
  await right.getByRole('button', { name: 'Refresh from discussion', exact: true }).click()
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
  await openIdeas()
  await page
    .getByRole('textbox', { name: 'Idea title', exact: true })
    .fill('Local delivery journey')
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('Recognizable action indicators')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  const controlBoxes = await Promise.all(
    [
      'Generate task breakdown',
      'Save breakdown draft',
      'Mark breakdown reviewed',
      'Create local Work Item batch',
      'Edit breakdown',
      'Discard breakdown edits'
    ].map((name) => controls.getByRole('button', { name, exact: true }).boundingBox())
  )
  expect(controlBoxes.every((box) => box && box.y === controlBoxes[0]!.y)).toBe(true)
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
  await page.getByRole('option', { name: 'Use indigo for action indicators', exact: true }).click()
  await tickets.getByRole('button', { name: 'Previous ticket', exact: true }).click()
  await tickets.getByRole('button', { name: 'Next ticket', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Ticket title', exact: true })).toHaveValue(
    'New temporary slice'
  )
  await expect(
    page
      .getByRole('region', { name: 'Ticket: New temporary slice', exact: true })
      .locator('.mantine-Pill-label')
      .getByText('Use indigo for action indicators', { exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Remove ticket', exact: true }).click()
  await expect(tickets.getByText('1 of 1', { exact: true })).toBeVisible()
  await page
    .getByRole('textbox', { name: 'Ticket title', exact: true })
    .fill('Reviewed action indicators')
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('First objective line\nSecond objective line')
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
  await expect(page.getByText('Accepted scope changed', { exact: true })).toBeVisible()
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
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Readable discovery')
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('Choose a clear action color')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  await expect(page.locator('[data-source-message]')).toContainText(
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
  await page.getByRole('button', { name: 'Preview specification', exact: true }).click()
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
          ideaId: reply.ideas.at(-1)!.id,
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
  const activeRows = active.getByRole('listitem')
  await expect(activeRows.first()).toHaveCSS('border-top-width', '0px')
  await expect(activeRows.first()).toHaveCSS('border-bottom-width', '1px')
  await expect(activeRows.last()).toHaveCSS('border-bottom-width', '0px')
  await active.getByRole('button', { name: 'First active Idea', exact: true }).press('Enter')
  await expect(page.getByRole('heading', { name: 'First active Idea', exact: true })).toBeVisible()
  await openIdeas()
  const archivedButton = main.getByRole('button', { name: 'Archived Ideas', exact: true })
  const mainBox = (await main.boundingBox())!
  const buttonBox = (await archivedButton.boundingBox())!
  expect(Math.abs(buttonBox.x + buttonBox.width / 2 - mainBox.x - mainBox.width / 2)).toBeLessThan(
    1
  )
  await archivedButton.click()
  const modal = page.getByRole('dialog', { name: 'Archived ideas', exact: true })
  const archived = modal.getByRole('list', { name: 'Archived ideas', exact: true })
  await expect(archived.getByRole('button')).toHaveText([
    'First archived IdeaPersonal',
    'Second archived IdeaPersonal'
  ])
  await expect(archived.getByRole('listitem').first()).toHaveCSS('border-top-width', '0px')
  await expect(archived.getByRole('listitem').first()).toHaveCSS('border-bottom-width', '1px')
  await expect(archived.getByRole('listitem').last()).toHaveCSS('border-bottom-width', '0px')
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
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Discussion controls')
  await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Explore navigation')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  const copy = messages.getByRole('button', { name: 'Copy agent message as Markdown', exact: true })
  const finding = messages.getByRole('button', { name: 'Save finding', exact: true })
  await expect(finding).toBeVisible()
  expect((await finding.boundingBox())!.x).toBeGreaterThan((await copy.boundingBox())!.x)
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
  expect(Math.abs((await menu.boundingBox())!.x - (await selector.boundingBox())!.x)).toBeLessThan(
    1
  )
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
  expect(Math.abs((await menu.boundingBox())!.x - (await selector.boundingBox())!.x)).toBeLessThan(
    1
  )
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

test('Ideas navigation has a centered All Ideas button and a persistent resizable boundary', async () => {
  const navigation = page.getByRole('complementary', { name: 'Main navigation', exact: true })
  const ideas = navigation.getByRole('region', { name: 'Ideas', exact: true })
  const allIdeas = ideas.getByRole('button', { name: 'All Ideas', exact: true })
  await expect(ideas.getByRole('button', { name: 'Ideas', exact: true })).toHaveCount(0)
  await allIdeas.click()
  await expect(allIdeas).toHaveAttribute('aria-current', 'page')
  const ideasBox = (await ideas.boundingBox())!
  const buttonBox = (await allIdeas.boundingBox())!
  expect(
    Math.abs(buttonBox.x + buttonBox.width / 2 - ideasBox.x - ideasBox.width / 2)
  ).toBeLessThan(1)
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

test('Ideas live at the bottom of navigation with Personal and project groups or recent activity', async () => {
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
      return reply.ideas.at(-1)!.id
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
  const boxes = await Promise.all([
    navigation.getByRole('region', { name: 'Projects', exact: true }).boundingBox(),
    ideas.boundingBox(),
    navigation.getByRole('button', { name: 'Inbox', exact: true }).boundingBox()
  ])
  expect(boxes[0]!.y + boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y + 1)
  expect(boxes[1]!.y + boxes[1]!.height).toBeLessThanOrEqual(boxes[2]!.y + 1)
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
  await expect(page.getByRole('button', { name: 'Create Idea', exact: true })).toBeVisible()
})

test('Project scaffolding from an Idea retains dismissed edits and creates only on submission', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openIdeas()
  await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Track actions locally')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const scaffold = right.getByRole('button', { name: 'Create project from Idea', exact: true })
  await expect(scaffold).toBeDisabled()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('FAIL_PROJECT')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(right.getByText('Reading discussion…', { exact: true })).toHaveCount(0)
  await expect(scaffold).toBeEnabled()
  // Discovery and Project defaults share the existing generation slot.
  await expect(
    right.getByRole('button', { name: 'Refresh from discussion', exact: true })
  ).toBeEnabled()
  await scaffold.click()
  await expect(right.getByRole('alert')).toContainText('invalid JSON')
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Use TypeScript for Action Tracker')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(scaffold).toBeEnabled()
  await expect(right.getByText('Reading discussion…', { exact: true })).toHaveCount(0)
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

test('Idea discussion supplies findings, questions, answers, summaries and research without retyping', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('Explore task persistence')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  const answerDialog = page.getByRole('dialog', { name: 'Edit answer', exact: true })
  await expect(answerDialog.getByText('Which format?', { exact: true })).toBeVisible()
  await expect(
    answerDialog.getByRole('textbox', { name: 'Human answer', exact: true })
  ).toHaveValue('JSON')
  await expect(
    answerDialog.getByRole('textbox', { name: 'Human answer', exact: true })
  ).toHaveJSProperty('tagName', 'TEXTAREA')
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/question-answer-modal.png')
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
  await openIdeas()
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('Avoid duplicate specifications')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  await page.getByRole('button', { name: 'Remove requirement 2', exact: true }).click()
  await expect(save).toBeDisabled()
  await page.getByRole('button', { name: 'Preview specification', exact: true }).click()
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
    const answer = await window.api.ideas.request({
      action: 'answer',
      ideaId,
      questionId: question.ideas[0].questions[0].id,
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
  expect(reply.ideas[0].revisions[1].questions[0].answer).toBe('#4338CA')
})

test('an unedited Idea proposal follows new choices in the discussion', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openIdeas()
  await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Choose an action color')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  await expect(page.getByRole('textbox', { name: 'Requirement 1', exact: true })).toHaveValue(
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
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Discussed color')
  await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Choose an action color')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  await expect(pendingDialog).toBeVisible()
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
  await expect(page.getByRole('textbox', { name: 'Requirement 1', exact: true })).toHaveValue(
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
  await expect(page.getByRole('textbox', { name: 'Requirement 2', exact: true })).toBeVisible()
  await specificationMenuAction('Discard edits')
  await expect(problem).toHaveValue('Primary actions need a distinct color')
  await expect(page.getByRole('textbox', { name: 'Requirement 2', exact: true })).toHaveCount(0)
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
})

test('Idea discovery retains personal history, focused decisions and exact reviewed revisions after restart', async () => {
  test.setTimeout(90_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Offline discovery')
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('Retain research before choosing a repository')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
  await expect(page.locator('[data-source-message]')).toContainText('Retained response')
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
  await page.getByRole('textbox', { name: 'Requirement 1', exact: true }).fill('Persist Ideas')
  await page
    .getByRole('textbox', { name: 'Acceptance criteria 1 (one per line)', exact: true })
    .fill('An Idea reopens after restart')
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeDisabled()
  await page
    .getByRole('complementary', { name: 'Supporting panel' })
    .getByRole('tab', { name: 'Idea', exact: true })
    .click()
  await page.locator('summary').filter({ hasText: 'Which format?' }).click()
  await page.getByRole('button', { name: 'Edit answer', exact: true }).click()
  await page.getByRole('textbox', { name: 'Human answer', exact: true }).fill('JSON')
  await page.getByRole('button', { name: 'Save answer', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Edit answer', exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Edit answer', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Human answer', exact: true })).toHaveValue('JSON')
  await page.keyboard.press('Escape')
  await openIdeaSpecification(true)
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
  await page.getByRole('button', { name: 'Review revision 2', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 2 · Reviewed'
  )
  await editIdeaSpecification()
  await page.getByRole('textbox', { name: 'Non-goals', exact: true }).fill('Cloud storage')
  await page.getByRole('button', { name: 'Save specification draft', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 3 · Draft'
  )
  await page.screenshot({ path: test.info().outputPath('idea-specification.png') })
  await page.getByRole('button', { name: 'Archive Idea', exact: true }).click()
  await page.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await openIdeaSpecification()
  await expect(page.getByRole('status', { name: 'Specification status', exact: true })).toHaveText(
    'Revision 3 · Draft'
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
    'Revision 3 · Draft'
  )
  const restored = await page.evaluate(async () => window.api.ideas.request({ action: 'state' }))
  expect(restored).toMatchObject({
    ok: true,
    ideas: [
      {
        id: personal.id,
        archived: false,
        revisions: [{ reviewedAt: null }, { reviewedAt: expect.any(String) }, { reviewedAt: null }]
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
    const idea = created.ideas[0]
    const content = {
      problem: 'Evidence is fragile',
      intendedBehavior: 'Retain drafts',
      constraints: '',
      nonGoals: '',
      decisionIds: [],
      sources: [],
      requirements: ['Keep local data', 'Keep source references'].map((text) => ({
        id: crypto.randomUUID(),
        text,
        acceptanceCriteria: ['Survives restart'],
        sources: []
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
    return draft.ideas[0]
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
  await page.getByRole('button', { name: 'Edit answer', exact: true }).click()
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
  await page.getByRole('button', { name: 'Edit answer', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Human answer', exact: true })).toHaveValue(
    'Keep this pending answer'
  )
  await page.keyboard.press('Escape')
  await openIdeaSpecification(true)
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeEnabled()
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Remove requirement 2', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Save specification draft', exact: true })
  ).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Review revision 1', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Close Draft safety', exact: true }).click()
  const unsaved = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await expect(unsaved).toBeVisible()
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
