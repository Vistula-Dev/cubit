import { expect, type Page } from '@playwright/test'
import type { Idea } from '../../src/shared/ideas/ideas'
import { page } from './app'

export async function openProjectSection(title: string): Promise<void> {
  await page.getByRole('region', { name: title, exact: true }).locator('summary').click()
}

export async function topMenuAction(menu: string, action: string): Promise<void> {
  await page.getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

export async function showSpecificationView(
  view: 'Structured' | 'Document',
  window: Page = page
): Promise<void> {
  await window
    .getByRole('radiogroup', { name: 'Specification view', exact: true })
    .getByText(view, { exact: true })
    .click()
}

export async function openInboxMenu(): Promise<void> {
  const go = page.getByRole('button', { name: 'Go', exact: true })
  if (await go.isVisible()) {
    await go.click()
  } else {
    await page.getByRole('button', { name: 'Application menu', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Go', exact: true }).hover()
  }
  await page.getByRole('menuitem', { name: 'Inbox', exact: true }).click()
}

export async function editIdeaSpecification(window: Page = page): Promise<void> {
  await showSpecificationView('Structured', window)
}

export async function openIdeaSpecification(edit = false): Promise<void> {
  const sidebar = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await sidebar.getByRole('tab', { name: 'Idea', exact: true }).click()
  await sidebar.getByRole('button', { name: /^(Draft|Open) specification$/ }).click()
  if (edit) await editIdeaSpecification()
}

export async function openIdeas(): Promise<void> {
  await expect(page.locator('[aria-label="Workspace editors"]')).toBeAttached()
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
}

export async function createIdea(objective: string, title?: string): Promise<void> {
  await expect(page.locator('[aria-label="Workspace editors"]')).toBeAttached()
  await page
    .getByRole('region', { name: 'Ideas', exact: true })
    .getByRole('button', { name: 'New Idea', exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: 'New Idea', exact: true })
  await dialog.getByRole('textbox', { name: 'What’s your idea?', exact: true }).fill(objective)
  if (title) {
    await dialog.getByRole('button', { name: 'Add a title', exact: true }).click()
    await dialog.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
  }
  await dialog.getByRole('button', { name: 'Save & discuss', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

export async function openProjectCreation(): Promise<void> {
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('E2E project')
}

export async function createWorkItem(prompt: string, repository = process.cwd()): Promise<void> {
  await openProjectCreation()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(repository)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await page.getByRole('button', { name: 'New Work Item' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(prompt)
  await dialog.getByRole('button', { name: 'Create Work Item' }).click()
  await page.getByRole('main').getByText(prompt, { exact: true }).click()
}

export async function createProject(repository = process.cwd()): Promise<void> {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(repository)
  await dialog.getByRole('button', { name: 'Create' }).click()
}

export async function createAndOpenProject(repository?: string): Promise<void> {
  await createProject(repository)
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
}

export async function sendMessage(message: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(message)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

/** Saves the latest answer of the open Idea discussion as a finding. */
export async function saveLatestFinding(text: string): Promise<void> {
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  const answers = messages.getByText('Retained response', { exact: true })
  const save = messages.getByRole('button', { name: 'Save finding', exact: true })
  // An answer shows before its Turn ends, and only then gets its button.
  await expect(save).toHaveCount(await answers.count())
  await answers.last().hover()
  await save.last().click()
  const dialog = page.getByRole('dialog', { name: 'Save a finding', exact: true })
  await dialog.getByRole('textbox', { name: 'Proposed finding', exact: true }).fill(text)
  await dialog.getByRole('button', { name: 'Save finding', exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** Attaches the Project that `createProject` made to the open Idea. */
export async function attachProjectToIdea(): Promise<void> {
  const sidebar = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await sidebar.getByRole('tab', { name: 'Idea', exact: true }).click()
  await sidebar.getByRole('button', { name: 'Attach Project', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Project context', exact: true })
  await dialog.getByRole('combobox', { name: 'Attach existing Project', exact: true }).click()
  await page.getByRole('option', { name: 'E2E project', exact: true }).click()
  await dialog.getByRole('button', { name: 'Attach Project', exact: true }).click()
  await expect(dialog).toBeHidden()
}

/**
 * Opens the comparison of two saved revisions of a new Idea. The second one moves R-004, edits a
 * criterion of R-014, adds R-015, removes R-002 and withdraws a decision. The Specification editor
 * cannot move requirements yet, so the revisions are saved through the app's own API.
 */
export async function openRevisionComparison(): Promise<void> {
  await createIdea('Decide what to keep', 'Log retention')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep logs for 30 days')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(
    page.getByRole('group', { name: 'Idea specification actions', exact: true })
  ).toBeVisible()
  await page.evaluate(async () => {
    const readIdea = async (): Promise<Idea> => {
      const state = await window.api.ideas.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      return state.ideas[0]
    }
    const { id: ideaId, conversationIds } = await readIdea()
    const read = await window.api.conversations.request({
      action: 'read',
      conversationId: conversationIds[0]
    })
    if (!read.ok) throw new Error(read.error)
    const conversation = read.conversation!
    const turn = conversation.turns[0]
    const source = {
      conversationId: conversation.id,
      turnId: turn.id,
      messageId: turn.messages[0].id
    }
    for (const text of ['Store logs as JSON', 'Keep logs on this computer'])
      await window.api.ideas.request({ action: 'propose', ideaId, text, sources: [source] })
    const [withdrawn, kept] = (await readIdea()).findings.map(({ id }) => id)
    for (const findingId of [withdrawn, kept])
      await window.api.ideas.request({ action: 'decide', ideaId, findingId, status: 'adopted' })
    const ids = await window.api.ideas.request({
      action: 'allocateSpecificationIds',
      ideaId,
      requirements: 15,
      criteria: 15
    })
    if (!ids.ok) throw new Error(ids.error)
    const requirements = ids.requirements.map((record, index) => ({
      ...record,
      text: `Logs of area ${record.number} are kept for 30 days`,
      acceptanceCriteria: [
        { ...ids.criteria[index], text: 'A log older than 30 days is deleted', sources: [] }
      ],
      sources: [],
      decisionIds: [],
      questionIds: []
    }))
    const content = {
      problem: 'Old logs fill the disk',
      intendedBehavior: 'Cubit deletes old logs by itself',
      requirements: requirements.slice(0, 14),
      constraints: '',
      nonGoals: '',
      decisionIds: [withdrawn, kept],
      sources: []
    }
    const first = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId,
      baseRevisionId: null,
      content
    })
    if (!first.ok) throw new Error(first.error)
    await window.api.ideas.request({
      action: 'decide',
      ideaId,
      findingId: withdrawn,
      status: 'rejected'
    })
    const [one, , three, four, ...rest] = requirements
    rest[9].acceptanceCriteria = [
      { ...rest[9].acceptanceCriteria[0], text: 'A log older than 14 days is deleted' }
    ]
    const second = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId,
      baseRevisionId: first.revision.id,
      content: { ...content, requirements: [four, one, three, ...rest], decisionIds: [kept] }
    })
    if (!second.ok) throw new Error(second.error)
  })
  await openIdeaSpecification()
  const summary = page.locator('summary').filter({ hasText: 'Compare saved revisions' })
  await summary.click()
  await summary.evaluate((element) => element.scrollIntoView({ block: 'start' }))
}

/**
 * Opens a saved Specification with 40 requirements. R-014 has two source messages, a decision, an
 * open question and a Work Item. The other requirements have no evidence. Only the app's own API can
 * write that many linked records in a reasonable time.
 */
export async function openLinkedSpecification(repository: string): Promise<void> {
  await createProject(repository)
  await createIdea('Decide how long to keep logs', 'Log retention')
  const answers = page
    .getByRole('region', { name: 'Conversation messages' })
    .getByText('Retained response', { exact: true })
  await sendMessage('Logs fill the disk after about a month')
  await expect(answers).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await sendMessage('Delete a log once it is 30 days old')
  await expect(answers).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await attachProjectToIdea()
  await page.evaluate(async () => {
    const readIdea = async (): Promise<Idea> => {
      const state = await window.api.ideas.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      return state.ideas[0]
    }
    const { id: ideaId, conversationIds } = await readIdea()
    const conversationId = conversationIds[0]
    const read = await window.api.conversations.request({ action: 'read', conversationId })
    if (!read.ok) throw new Error(read.error)
    const sources = read.conversation!.turns.map((turn) => ({
      conversationId,
      turnId: turn.id,
      messageId: turn.messages.find(({ role }) => role === 'user')!.id
    }))
    const check = async (request: Promise<{ ok: boolean; error?: string }>): Promise<void> => {
      const reply = await request
      if (!reply.ok) throw new Error(reply.error)
    }
    const text = 'Keep logs on this computer'
    await check(
      window.api.ideas.request({ action: 'propose', ideaId, text, sources: [sources[0]] })
    )
    const findingId = (await readIdea()).findings[0].id
    await check(
      window.api.ideas.request({ action: 'decide', ideaId, findingId, status: 'adopted' })
    )
    await check(
      window.api.ideas.request({
        action: 'addQuestion',
        ideaId,
        text: 'Is retention the same for error logs?',
        blocking: false
      })
    )
    const questionId = (await readIdea()).questions[0].id
    const ids = await window.api.ideas.request({
      action: 'allocateSpecificationIds',
      ideaId,
      requirements: 40,
      criteria: 40
    })
    if (!ids.ok) throw new Error(ids.error)
    const requirements = ids.requirements.map((record, index) => ({
      ...record,
      text: `Logs of area ${record.number} are kept for 30 days`,
      acceptanceCriteria: [
        {
          ...ids.criteria[index],
          text: 'A log older than 30 days is deleted',
          sources: record.number === 14 ? [sources[1]] : []
        }
      ],
      sources: record.number === 14 ? [sources[0]] : [],
      decisionIds: record.number === 14 ? [findingId] : [],
      questionIds: record.number === 14 ? [questionId] : []
    }))
    const saved = await window.api.ideas.request({
      action: 'saveSpecification',
      ideaId,
      baseRevisionId: null,
      content: {
        problem: 'Old logs fill the disk',
        intendedBehavior: 'Cubit deletes old logs by itself',
        requirements,
        constraints: 'Works offline',
        nonGoals: '',
        decisionIds: [findingId],
        sources: []
      }
    })
    if (!saved.ok) throw new Error(saved.error)
    const revisionId = saved.revision.id
    await check(window.api.ideas.request({ action: 'reviewSpecification', ideaId, revisionId }))
    const [linked, ...others] = [
      requirements[13],
      ...requirements.filter(({ number }) => number !== 14)
    ]
    await check(
      window.api.ideas.request({
        action: 'saveBreakdown',
        ideaId,
        revisionId,
        baseBreakdownId: null,
        content: {
          tickets: [
            {
              id: crypto.randomUUID(),
              title: 'Delete old logs of area 14',
              objective: 'Old logs are gone',
              exclusions: '',
              acceptanceCriteria: ['A log older than 30 days is deleted'],
              requirementIds: [linked.id],
              decisionIds: [findingId],
              blockers: []
            }
          ],
          deferrals: others.map(({ id }) => ({
            requirementId: id,
            kind: 'deferred' as const,
            reason: 'Later'
          }))
        }
      })
    )
    const breakdownId = (await readIdea()).breakdowns![0].id
    await check(window.api.ideas.request({ action: 'reviewBreakdown', ideaId, breakdownId }))
    await check(
      window.api.ideas.request({ action: 'createBatch', ideaId, breakdownId, conversationId })
    )
  })
  await openIdeaSpecification()
  // The open view does not replace its content with a revision that was saved elsewhere.
  await page.getByRole('button', { name: 'Load current revision', exact: true }).click()
  await expect(
    page.getByRole('article', { name: 'Specification document', exact: true })
  ).toContainText('R-014 · Logs of area 14')
}
