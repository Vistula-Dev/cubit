import { planningConversation } from '../tests/support/planningConversation'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { WorkItemData } from '../src/shared/projects'
import { createWorkItemTimelineEntry } from '../src/shared/workItems/workItemTimeline'
import { closeAndCheckProcesses, closeApp, launchApp, page, test, userData } from './support/app'
import { createWorkItem, openProjectCreation } from './support/steps'

test('built Electron app keeps the renderer sandboxed and opens the Work Item timeline', async () => {
  expect(
    await page.evaluate(() => ({
      conversations: typeof window.api.conversations.request,
      electron: typeof (window as unknown as { electron?: unknown }).electron,
      process: typeof (window as unknown as { process?: unknown }).process,
      require: typeof (window as unknown as { require?: unknown }).require
    }))
  ).toEqual({
    conversations: 'function',
    electron: 'undefined',
    process: 'undefined',
    require: 'undefined'
  })

  await createWorkItem('Open the timeline')
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Open the timeline'
  )
  await expect(page.getByRole('dialog', { name: 'Edit Work Item' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Timeline' })).toBeVisible()
  await expect(page.getByText('Work Item Created', { exact: true })).toBeVisible()
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].assistanceMode
    })
    .toBe(true)
  await page
    .getByRole('region', { name: 'Work item details', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await expect(page.getByRole('region', { name: 'Backlog column', exact: true })).toContainText(
    'Open the timeline'
  )
  await expect(page.getByRole('radio', { name: 'Automation', exact: true })).toHaveCount(0)
  await closeAndCheckProcesses()
})

test('work item edits autosave, reserve controls, stack in narrow panes and confirm deletion in a modal', async () => {
  await createWorkItem('Editable item')
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  const timeline = page.getByRole('region', { name: 'Work item timeline', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  const persisted = async (): Promise<WorkItemData> =>
    page.evaluate(async () => {
      const reply = await window.api.projects.request({ action: 'state' })
      if (!reply.ok) throw new Error(reply.error)
      return reply.workItems[0]
    })
  await expect(details.getByRole('button', { name: 'Bold', exact: true })).toBeHidden()
  await name.fill('  Saved item  ')
  await description.focus()
  await expect.poll(async () => (await persisted()).name).toBe('Saved item')
  await expect(name).toHaveValue('Saved item')
  await expect(details.getByRole('button', { name: 'Bold', exact: true })).toBeVisible()
  const before = await description.boundingBox()
  await description.fill('A saved description')
  await name.focus()
  await expect.poll(async () => (await persisted()).description).toContain('A saved description')
  await expect(details.getByRole('button', { name: 'Copy as Markdown' })).toBeHidden()
  expect((await description.boundingBox())!.y).toBe(before!.y)
  await name.fill('')
  await description.focus()
  await expect(details.getByRole('alert')).toHaveText('Work item name is required')
  expect((await persisted()).name).toBe('Saved item')
  await name.fill('Saved item')
  await name.blur()
  await expect(details.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Work item rich text controls')
  await settings
    .getByRole('switch', { name: 'Work item rich text controls', exact: true })
    .uncheck()
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).not.toHaveAttribute(
    'data-loading',
    'true'
  )
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  await details.getByRole('button', { name: 'E2E project', exact: true }).click()
  await page.getByRole('button', { name: 'New Work Item', exact: true }).click()
  const creation = page.getByRole('dialog', { name: 'New Work Item', exact: true })
  await expect(creation.getByRole('button', { name: 'Bold', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Saved item', exact: true }).click()
  await description.focus()
  await expect(details.getByRole('button', { name: 'Bold', exact: true })).toHaveCount(0)
  await description.press('ControlOrMeta+a')
  await description.press('Backspace')
  await expect(description).toHaveText('')
  await description.pressSequentially('**Markdown** ')
  await expect(description.locator('strong')).toHaveText('Markdown')
  await name.focus()
  await expect
    .poll(async () => (await persisted()).description)
    .toMatch(/<strong>Markdown\s*<\/strong>/)
  await page.evaluate(() =>
    window.api.settings.request({ action: 'patch', patch: { 'workItem.richTextControls': true } })
  )
  await name.blur()
  await page.setViewportSize({ width: 2200, height: 1000 })
  await expect
    .poll(async () => (await timeline.boundingBox())!.x > (await details.boundingBox())!.x)
    .toBe(true)
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'work-item-wide.png') })
  await page.setViewportSize({ width: 800, height: 1000 })
  await expect
    .poll(async () => (await timeline.boundingBox())!.y > (await details.boundingBox())!.y)
    .toBe(true)
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'work-item-narrow.png')
  })
  await details.getByRole('button', { name: 'Delete Work Item', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Delete Work Item', exact: true })
  await expect(modal).toContainText('Delete this work item permanently?')
  await modal.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect((await persisted()).name).toBe('Saved item')
  await expect(details.getByRole('button', { name: 'Start planning', exact: true })).toHaveCount(0)
  const conversations = details.getByRole('region', { name: 'Conversations', exact: true })
  await expect(conversations).toHaveCount(0)
  await details.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect.poll(async () => (await persisted()).assistanceMode).toBe(true)
  await expect(conversations).toHaveCount(0)
  const beforePlanning = (await persisted()).timeline
  await details.getByRole('button', { name: 'Start planning', exact: true }).click()
  const planningModal = page.getByRole('dialog', { name: 'Start planning', exact: true })
  await expect(planningModal.getByText('Difficulty estimate', { exact: true })).toBeVisible()
  await expect(planningModal.getByText('Planning', { exact: true })).toBeVisible()
  await planningModal.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect((await persisted()).timeline).toEqual(beforePlanning)
  await expect(details).toBeVisible()
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  document.conversations = [planningConversation(document.workItems[0])]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  const reopened = page.getByRole('region', { name: 'Work item details', exact: true })
  const reopenedConversations = reopened.getByRole('region', { name: 'Conversations', exact: true })
  const planningCard = reopenedConversations.getByRole('button', {
    name: 'Open planning conversation'
  })
  await expect(planningCard).toBeEnabled()
  await reopened.getByRole('switch', { name: 'Assistance mode' }).uncheck()
  await expect(reopenedConversations).toHaveCount(0)
  await reopened.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect(planningCard).toBeEnabled()
  await planningCard.click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
})

test('deleting a Work Item removes its Conversation from the sidebar and its open tab', async () => {
  await createWorkItem('Delete with conversation')
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const conversation = {
    ...planningConversation(document.workItems[0]),
    title: 'Orphaned conversation'
  }
  document.conversations = [conversation]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  const sidebar = page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('region', { name: 'Conversations', exact: true })
  await sidebar.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  const row = sidebar.locator('[data-sidebar-row]', { hasText: conversation.title })
  const tab = page.getByRole('tab', { name: conversation.title, exact: true })
  await row.dblclick()
  await expect(tab).toBeVisible()
  const reply = await page.evaluate(
    (workItemId) => window.api.projects.request({ action: 'deleteWorkItem', workItemId }),
    document.workItems[0].id
  )
  expect(reply.ok).toBe(true)
  await expect(row).toHaveCount(0)
  await expect(tab).toHaveCount(0)
})

interface EditedText {
  name?: string
  description?: string
}

/** Saves an edit the way another window does, from the latest saved values. */
async function saveElsewhere(record: 'workItem' | 'project', changes: EditedText): Promise<void> {
  await page.evaluate(
    async ({ record, changes }) => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      const { id, name, description } = (record === 'project' ? state.projects : state.workItems)[0]
      const edit = { ...changes, base: { name, description } }
      const reply = await window.api.projects.request(
        record === 'project'
          ? { action: 'edit', projectId: id, ...edit }
          : { action: 'editWorkItem', workItemId: id, ...edit }
      )
      if (!reply.ok) throw new Error(reply.error)
    },
    { record, changes }
  )
}

async function savedText(record: 'workItem' | 'project'): Promise<Required<EditedText>> {
  return page.evaluate(async (record) => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const { name, description } = (record === 'project' ? state.projects : state.workItems)[0]
    return { name, description }
  }, record)
}

test('a description changed elsewhere is compared and combined instead of overwritten', async () => {
  await createWorkItem('Compare versions')
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Compare versions', exact: true })
  const save = dialog.getByRole('button', { name: 'Save', exact: true })

  // Changes of different fields are combined without a question.
  await description.fill('My first text')
  await saveElsewhere('workItem', { name: 'Renamed elsewhere' })
  await expect(name).toHaveValue('Renamed elsewhere')
  await name.focus()
  await expect
    .poll(() => savedText('workItem'))
    .toEqual({ name: 'Renamed elsewhere', description: '<p>My first text</p>' })
  await expect(dialog).toHaveCount(0)

  await description.fill('My text')
  await saveElsewhere('workItem', { description: '<p>Their text</p>' })
  await name.focus()
  await expect(dialog).toContainText('Their text')
  await expect(dialog).toContainText('My text')
  await expect(save).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(description).toHaveText('My text')
  expect((await savedText('workItem')).description).toBe('<p>Their text</p>')
  await expect(details.getByRole('alert')).toContainText('Your draft is kept')

  await description.focus()
  await name.focus()
  await dialog.getByRole('radio', { name: 'Combine', exact: true }).check()
  const combined = dialog.getByRole('textbox', { name: 'Combined description', exact: true })
  const result = dialog.getByRole('region', { name: 'Resulting description', exact: true })
  await expect(combined).toContainText('My text')
  await expect(combined).toContainText('Their text')
  await combined.press('ControlOrMeta+End')
  await combined.pressSequentially(' and more')
  await expect(result).toContainText('My text')
  await expect(result).toContainText('Their text and more')
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    animations: 'disabled',
    path: join(process.cwd(), 'output', 'playwright', 'compare-versions.png')
  })

  await saveElsewhere('workItem', { description: '<p>Newer text</p>' })
  await expect(dialog.getByRole('status')).toContainText('changed again')
  await expect(dialog).toContainText('Newer text')
  await expect(result).toContainText('Their text and more')
  expect((await savedText('workItem')).description).toBe('<p>Newer text</p>')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(async () => (await savedText('workItem')).description)
    .toBe('<p>My text</p><p>Their text and more</p>')
  await expect(description).toContainText('My text')
  await expect(details.getByRole('alert')).toHaveCount(0)
  await expect(details.getByText('Unsaved changes')).toHaveCount(0)

  // The next edit starts from the combined text.
  await description.fill('Final text')
  await name.focus()
  await expect.poll(async () => (await savedText('workItem')).description).toBe('<p>Final text</p>')
  await expect(dialog).toHaveCount(0)
})

test('a Project draft combines with other fields and is compared for the same field', async () => {
  await createWorkItem('Project versions')
  await page
    .getByRole('region', { name: 'Work item details', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Compare versions', exact: true })
  await description.fill('My text')
  await saveElsewhere('project', { name: 'Renamed elsewhere' })
  await expect(name).toHaveValue('Renamed elsewhere')
  await name.focus()
  await expect
    .poll(() => savedText('project'))
    .toEqual({ name: 'Renamed elsewhere', description: '<p>My text</p>' })

  await name.fill('My name')
  await saveElsewhere('project', { name: 'Their name' })
  await description.focus()
  await dialog.getByRole('radio', { name: 'Use the other version', exact: true }).check()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(name).toHaveValue('Their name')

  // Text typed while the refused save was on its way is compared too, not dropped.
  await saveElsewhere('project', { name: 'Newest name' })
  await name.fill('First try')
  await saveElsewhere('project', { name: 'Newer than the draft' })
  await name.evaluate((input) => {
    const type = (text: string): void => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    input.focus()
    input.blur()
    input.focus()
    type('Second try')
    input.blur()
  })
  await expect(dialog).toContainText('Second try')
  await dialog.getByRole('radio', { name: 'Keep mine', exact: true }).check()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => (await savedText('project')).name).toBe('Second try')
  await name.fill('Final name')
  await description.focus()
  await expect.poll(async () => (await savedText('project')).name).toBe('Final name')
  await expect(dialog).toHaveCount(0)
})

test('work item timeline filters levels and keeps details collapsed', async () => {
  await createWorkItem('Timeline levels')
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  document.workItems[0].timeline.push(
    createWorkItemTimelineEntry({
      type: 'check_successful',
      description: 'Debug detail',
      payload: {
        checkId: randomUUID(),
        name: 'Test',
        command: 'test',
        workingDirectory: '.',
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        exitCode: 0,
        stdout: '',
        stderr: '',
        outcome: 'pass'
      }
    }),
    createWorkItemTimelineEntry({ type: 'checks_started', description: 'Info detail' }),
    createWorkItemTimelineEntry({
      type: 'implementation_warning',
      description: 'Warning detail',
      payload: { message: 'Warning', terminal: false }
    }),
    createWorkItemTimelineEntry({
      type: 'implementation_error',
      description: 'Error detail',
      payload: { message: 'Error', terminal: false }
    }),
    createWorkItemTimelineEntry({ type: 'moved_to_complete', description: 'Decision detail' })
  )
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  const timeline = page.getByRole('region', { name: 'Work item timeline', exact: true })
  await expect(timeline.locator('li')).toHaveCount(5)
  await expect(timeline.getByText('Check Successful', { exact: true })).toHaveCount(0)
  await expect(timeline.getByText('Info detail', { exact: true })).toBeHidden()
  await timeline.locator('li').filter({ hasText: 'Checks Started' }).locator('summary').click()
  await expect(timeline.getByText('Info detail', { exact: true })).toBeVisible()
  await timeline.getByRole('combobox', { name: 'Minimum event level' }).click()
  await page.getByRole('option', { name: 'Debug', exact: true }).click()
  await expect(timeline.locator('li')).toHaveCount(6)
  await timeline.getByRole('combobox', { name: 'Minimum event level' }).click()
  await page.getByRole('option', { name: 'Error', exact: true }).click()
  await expect(timeline.locator('li')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Start planning', exact: true })).toHaveCount(0)
})

test('work item creator selects project and status, and assistance resets status to Draft', async () => {
  await createWorkItem('Existing item')
  await openProjectCreation()
  const projectModal = page.getByRole('dialog')
  await projectModal.getByRole('textbox', { name: 'Name', exact: true }).fill('Other project')
  await projectModal.getByRole('textbox', { name: 'Local repository folder' }).fill(process.cwd())
  await projectModal.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(projectModal).toHaveCount(0)
  const otherProjectId = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    return state.ok ? state.projects.find(({ name }) => name === 'Other project')?.id : undefined
  })
  expect(otherProjectId).toBeTruthy()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await page.getByRole('button', { name: 'New Work Item', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'New Work Item', exact: true })
  await expect(modal.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue(
    'E2E project'
  )
  const status = modal.getByRole('button', { name: 'Starting status', exact: true })
  await expect(status).toHaveText('Draft')
  await status.click()
  await page.getByRole('menuitem', { name: 'Completed', exact: true }).click()
  await expect(status).toHaveText('Completed')
  const assistance = modal.getByRole('switch', { name: 'Assistance mode', exact: true })
  await assistance.check()
  await expect(status).toHaveText('Draft')
  await expect(status).toBeDisabled()
  await assistance.uncheck()
  await expect(status).toHaveText('Draft')
  await expect(status).toBeEnabled()
  await status.click()
  await page.getByRole('menuitem', { name: 'Review', exact: true }).click()
  await modal.getByRole('combobox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: 'Other project', exact: true }).click()
  await modal.getByRole('textbox', { name: 'Name', exact: true }).fill('Selected project item')
  await modal.getByRole('button', { name: 'Create Work Item', exact: true }).click()
  await expect(modal).toHaveCount(0)
  const persisted = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(persisted.ok).toBe(true)
  if (persisted.ok) {
    const item = persisted.workItems.find(({ name }) => name === 'Selected project item')!
    expect(item.projectId).toBe(otherProjectId)
    expect(item.timeline.at(-1)?.type).toBe('moved_to_review')
  }
  await page.getByRole('button', { name: 'New Work Item', exact: true }).click()
  await expect(modal.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue(
    'E2E project'
  )
  await expect(status).toHaveText('Draft')
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    animations: 'disabled',
    path: join(process.cwd(), 'output', 'playwright', 'work-item-creator.png')
  })
})

test('project Kanban counts and collapses columns without widening their neighbors', async () => {
  await createWorkItem('Counted work item')
  await page
    .getByRole('region', { name: 'Work item details', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await page.setViewportSize({ width: 2200, height: 1000 })
  const backlog = page.getByRole('region', { name: 'Backlog column', exact: true })
  const planning = page.getByRole('region', { name: 'Planning column', exact: true })
  const running = page.getByRole('region', { name: 'In progress column', exact: true })
  await expect(backlog).toContainText('Backlog1')
  await expect(planning).toContainText('Planning0')
  await expect(page.getByRole('button', { name: 'Open Conversation', exact: true })).toHaveCount(0)
  const before = (await planning.boundingBox())!
  const neighbor = (await running.boundingBox())!
  await planning.hover()
  await planning.getByRole('button', { name: 'Collapse Planning column' }).click()
  await expect(planning.getByRole('button', { name: 'Expand Planning column' })).toBeVisible()
  expect((await planning.boundingBox())!.width).toBeLessThan(before.width)
  expect((await running.boundingBox())!.width).toBeCloseTo(neighbor.width, 0)
  expect((await running.boundingBox())!.x).toBeLessThan(neighbor.x)
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'kanban-wide-collapsed.png')
  })
  await page.reload()
  await expect(planning.getByRole('button', { name: 'Expand Planning column' })).toBeVisible()
  await planning.getByRole('button', { name: 'Expand Planning column' }).click()
  await page.setViewportSize({ width: 900, height: 1000 })
  const runningBefore = (await running.boundingBox())!.y
  await planning.hover()
  await planning.getByRole('button', { name: 'Collapse Planning column' }).click()
  expect((await running.boundingBox())!.y).toBeLessThan(runningBefore)
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'kanban-narrow-collapsed.png')
  })
  await planning.getByRole('button', { name: 'Expand Planning column' }).click()
  await expect(planning.getByRole('button', { name: 'Collapse Planning column' })).toBeVisible()
  // A change right before the page closes is saved too.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[aria-label="Collapse Planning column"]')!.click()
    setTimeout(() => location.reload(), 30)
  })
  await page.waitForEvent('load')
  await expect(planning.getByRole('button', { name: 'Expand Planning column' })).toBeVisible()
})

test('archive, undo and restore a Work Item from the board', async () => {
  await createWorkItem('Keep history')
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  await details.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(details.getByRole('button', { name: 'Restore', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(details.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Keep history'
  )
  await details.getByRole('button', { name: 'E2E project', exact: true }).click()
  const backlog = page.getByRole('region', { name: 'Backlog column' })
  const archive = page.getByRole('menuitem', { name: 'Archive', exact: true })
  await backlog.getByRole('button', { name: 'Work Item actions', exact: true }).click()
  await expect(archive).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(archive).toHaveCount(0)
  await backlog.getByText('Keep history', { exact: true }).click({ button: 'right' })
  await archive.click()
  await expect(backlog).not.toContainText('Keep history')
  await page.getByRole('button', { name: 'Archived (1)' }).click()
  const list = page.getByRole('dialog', { name: 'Archived Work Items' })
  await expect(list).toContainText('Backlog')
  await list.getByRole('button', { name: 'Restore' }).click()
  await expect(backlog).toContainText('Keep history')
})
