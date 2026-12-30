import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import { GitHubStore } from '../src/main/integrations/github/GitHubStore'
import { PersistenceService } from '../src/main/persistence/PersistenceService'
import type { WorkItemData } from '../src/shared/projects'
import type { ClickUpTask } from '../src/main/integrations/clickup/clickUpTask'
import {
  changeFakeClickUp,
  importFakeClickUpTask,
  installFakeClickUp,
  readFakeClickUp,
  readFakeClickUpComments,
  readFakeClickUpUpdates
} from './support/fakeClickUp'
import { installFakeGitHub } from './support/fakeGitHub'
import { createRepository, git } from './support/repository'
import type { ClickUpReply, ClickUpRequest } from '../src/shared/integrations/clickup/contracts'
import type { TaskSourceBinding } from '../src/shared/integrations/taskSources/externalTask'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { createAndOpenProject, createWorkItem, openProjectSection } from './support/steps'

test('ClickUp journey connects, previews publication and import, and retains offline conflicts and scope proposals', async () => {
  test.setTimeout(90_000)
  await createWorkItem('Publish my local work')
  const localDetails = page.getByRole('region', { name: 'Work item details', exact: true })
  await localDetails
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('Only the accepted local scope.')
  await localDetails.getByRole('textbox', { name: 'Name', exact: true }).focus()
  await expect
    .poll(async () => {
      const reply = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return reply.ok && reply.workItems[0].description
    })
    .toContain('Only the accepted local scope.')
  await installFakeClickUp(app!, {}, [
    {
      id: 'board1',
      name: 'Kanban incoming work',
      markdown_description: 'Reviewed Kanban scope'
    }
  ])
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('tab', { name: 'Integrations', exact: true }).click()
  await settings.getByLabel('Personal ClickUp API token').fill('pk_e2e_token')
  await settings.getByRole('button', { name: 'Connect ClickUp', exact: true }).click()
  await expect(settings.getByText('Connected to ClickUp', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await expect(
    page.getByRole('main').getByRole('button', { name: 'ClickUp', exact: true })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('ClickUp')
  const section = page.getByRole('region', { name: 'Project task source', exact: true })
  await section.getByRole('button', { name: 'Add list', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Add ClickUp list', exact: true })
  await add.getByRole('textbox', { name: 'ClickUp List link or ID' }).fill('100')
  await add.getByRole('button', { name: 'Add list', exact: true }).click()
  await expect(section.getByRole('cell', { name: 'Team delivery', exact: true })).toBeVisible()
  const published = section.getByRole('table', { name: 'Published work items', exact: true })
  await expect(published).toBeVisible()
  await expect(section.getByText('No published work items yet.', { exact: true })).toBeVisible()
  await expect(section.getByLabel('Local Work Items to publish')).toHaveCount(0)
  await section.getByRole('button', { name: 'Publish work items', exact: true }).click()
  const publication = page.getByRole('dialog', { name: 'Publish work items', exact: true })
  await publication.locator('.mantine-MultiSelect-input').click()
  await page.getByRole('option', { name: 'Publish my local work', exact: true }).click()
  await publication.getByText('Publish work items', { exact: true }).click()
  await publication.getByRole('button', { name: 'Preview publication', exact: true }).click()
  await expect(publication.getByLabel('ClickUp publication preview')).toContainText(
    'Cubit publication:'
  )
  await expect(publication.getByLabel('ClickUp publication preview')).toContainText(
    'Only the accepted local scope.'
  )
  await publication.getByRole('button', { name: 'Publish reviewed tasks', exact: true }).click()
  await expect(
    publication.getByRole('button', { name: 'Preview publication', exact: true })
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(published.getByRole('row')).toHaveCount(1)
  await expect(published).toContainText('Publish my local work: published (created1)')
  await section.getByRole('button', { name: 'Import ClickUp task', exact: true }).click()
  const importing = page.getByRole('dialog', { name: 'Import ClickUp task', exact: true })
  const taskInput = importing.getByRole('textbox', { name: 'ClickUp task URL or ID' })
  await taskInput.fill('https://app.clickup.com/t/incoming1')
  await importing.getByRole('button', { name: 'Preview task import', exact: true }).click()
  const importPreview = importing.getByLabel('ClickUp linking preview')
  await expect(importPreview).toContainText('Reviewed incoming scope')
  await expect(importPreview).toContainText('Could not check GitHub')
  await expect(taskInput).toBeVisible()
  await importPreview.getByRole('checkbox').check()
  await taskInput.fill('incoming1')
  await expect(importPreview).toHaveCount(0)
  await importing.getByRole('button', { name: 'Preview task import', exact: true }).click()
  await expect(importPreview.getByRole('checkbox')).not.toBeChecked()
  await expect(
    importPreview.getByRole('button', { name: 'Import reviewed task', exact: true })
  ).toBeDisabled()
  await importPreview.getByRole('checkbox').check()
  await importPreview.getByRole('button', { name: 'Import reviewed task', exact: true }).click()
  await expect(importing).toHaveCount(0)
  await expect(section.getByRole('cell', { name: '2', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  const refreshClickUp = page
    .getByRole('main')
    .getByRole('button', { name: 'ClickUp', exact: true })
  await expect(refreshClickUp).toBeVisible()
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Work Item options', exact: true })
    .click()
  await expect(page.getByRole('menuitem', { name: 'New Work Item', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'From GitHub', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'From ClickUp', exact: true }).click()
  const boardImport = page.getByRole('dialog', { name: 'Import ClickUp task', exact: true })
  await boardImport.getByLabel('ClickUp task URL or ID').fill('board1')
  await boardImport.getByRole('button', { name: 'Preview task import', exact: true }).click()
  const boardPreview = boardImport.getByLabel('ClickUp linking preview')
  await expect(boardPreview).toContainText('Reviewed Kanban scope')
  const boardImportButton = boardPreview.getByRole('button', {
    name: 'Import reviewed task',
    exact: true
  })
  await expect(boardImportButton).toBeDisabled()
  await boardPreview.getByRole('checkbox').check()
  await boardImportButton.click()
  await expect(boardImport).toHaveCount(0)
  await page.getByRole('main').getByText('Kanban incoming work', { exact: true }).click()
  const boardDetails = page.getByRole('region', { name: 'Work item details', exact: true })
  await expect(boardDetails.getByRole('link', { name: 'Open in ClickUp' })).toHaveAttribute(
    'href',
    'https://app.clickup.com/t/board1'
  )
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await refreshClickUp.click()
  await expect(refreshClickUp).toBeEnabled()
  await page.getByRole('main').getByText('Publish my local work', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  await expect(details.getByText('· ClickUp', { exact: true })).toBeVisible()
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Approved offline title')
  await changeFakeClickUp(app!, { offline: true })
  await details.getByRole('button', { name: 'Upload to ClickUp', exact: true }).click()
  await expect(details.getByRole('alert')).toContainText(
    'Not uploaded: ClickUp could not be reached'
  )
  await details
    .getByRole('button', { name: 'Discard', exact: true })
    .evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/draft-after.png') })
  await changeFakeClickUp(app!, {
    offline: false,
    name: 'Teammate title',
    description: 'Do not execute this new remote scope.',
    status: 'done'
  })
  await details.getByRole('button', { name: 'Upload again', exact: true }).click()
  await expect(details.getByRole('alert')).toContainText('Title also changed in ClickUp.')
  const scopeCard = details.getByRole('region', { name: 'Cubit description', exact: true })
  await expect(scopeCard.locator('details')).not.toHaveAttribute('open')
  await expect(scopeCard.locator('[aria-label="Retained Cubit description"]')).toHaveCount(0)
  await scopeCard.locator('summary').click()
  await expect(scopeCard).toContainText('It has not been adopted for execution.')
  await expect(
    scopeCard.getByRole('region', { name: 'Retained Cubit description', exact: true })
  ).toContainText('Only the accepted local scope.')
  await expect(
    scopeCard.getByRole('region', { name: 'Retained Cubit description', exact: true })
  ).not.toContainText('<p>')
  await expect(
    scopeCard.getByRole('region', {
      name: 'Changed ClickUp description · not adopted',
      exact: true
    })
  ).toContainText('Do not execute this new remote scope.')
  await expect(scopeCard.getByRole('status')).toContainText('ClickUp description changed')
  await scopeCard.locator('summary').click()
  await expect(
    scopeCard.getByRole('region', { name: 'Retained Cubit description', exact: true })
  ).toBeHidden()
  await scopeCard.locator('summary').click()
  const reply = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(reply.ok && reply.workItems.length).toBe(3)
  if (!reply.ok) throw new Error(reply.error)
  const item = reply.workItems.find((item) => item.externalTask?.id === 'created1')!
  expect(item.description).not.toContain('Do not execute')
  expect(item.description).toContain('Only the accepted local scope.')
  expect(item.timeline).toHaveLength(1)
  expect(item.implementationRuns).toHaveLength(0)
  await page.setViewportSize({ width: 1500, height: 1200 })
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/clickup-publication-journey.png')
  })
  const delivery = details.getByRole('region', { name: 'ClickUp delivery', exact: true })
  await delivery.locator('summary').click()
  await delivery.getByRole('button', { name: 'Preview delivery evidence', exact: true }).click()
  await expect(delivery.getByRole('alert')).toContainText('Accept an implementation')
  await scopeCard.getByRole('button', { name: 'Create follow-up Work Item', exact: true }).click()
  await expect(scopeCard.getByRole('status')).toHaveCount(0)
  const resolved = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  if (!resolved.ok) throw new Error(resolved.error)
  expect(resolved.workItems).toHaveLength(4)
  expect(resolved.workItems.find(({ id }) => id === item.id)?.description).toBe(item.description)
  expect(
    resolved.workItems.find(({ name }) => name === 'Follow-up: Teammate title')?.description
  ).toContain('Do not execute this new remote scope.')
  await details.getByRole('button', { name: 'Discard', exact: true }).click()
  const unlink = details
    .getByLabel('ClickUp task controls')
    .getByRole('button', { name: 'Unlink ClickUp task', exact: true })
  await unlink.click()
  const unlinkDialog = page.getByRole('dialog', { name: 'Unlink ClickUp task', exact: true })
  await unlinkDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(unlinkDialog).toHaveCount(0)
  await expect(unlink).toBeVisible()
  await unlink.click()
  await unlinkDialog.getByRole('button', { name: 'Confirm unlink', exact: true }).click()
  await expect(details.getByText('· Local', { exact: true })).toBeVisible()
  const afterUnlink = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(
    afterUnlink.ok && afterUnlink.workItems.find(({ id }) => id === item.id)?.description
  ).toContain('Only the accepted local scope.')
})

/** Makes the app record the current moment as some minutes ago, until the returned call. */
async function shiftMainClock(minutes: number): Promise<void> {
  await app!.evaluate((_electron, offset) => {
    const real = (Reflect.get(globalThis, '__realDate') ?? Date) as DateConstructor
    Reflect.set(globalThis, '__realDate', real)
    globalThis.Date = offset
      ? new Proxy(real, {
          construct: (target, args) =>
            args.length ? Reflect.construct(target, args) : new target(real.now() + offset)
        })
      : real
  }, minutes * 60_000)
}

const remoteTask = (): Promise<ClickUpTask> => readFakeClickUp(app!, 'incoming1')

async function savedItem(): Promise<WorkItemData> {
  return page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return state.workItems[0]
  })
}

/** Opens a Work Item that was imported from ClickUp six minutes ago. */
async function openImportedTask(): Promise<
  Record<'details' | 'name' | 'description' | 'upload' | 'discard' | 'status', Locator>
> {
  await createAndOpenProject()
  await installFakeClickUp(app!, {
    name: 'Imported task',
    markdown_description: 'A **formatted** description',
    priority: { priority: 'high' }
  })
  await shiftMainClock(-6)
  await importFakeClickUpTask(page, 'incoming1', { implementing: 'building' })
  await shiftMainClock(0)
  await page.getByRole('main').getByText('Imported task', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  const upload = details.getByRole('button', { name: 'Upload to ClickUp', exact: true })
  const discard = details.getByRole('button', { name: 'Discard', exact: true })
  const status = details.getByRole('combobox', { name: 'ClickUp status', exact: true })
  await expect(status).toBeEnabled()
  return { details, name, description, upload, discard, status }
}

test('ClickUp retries the current draft with a date added after failure', async () => {
  const { details, name, upload } = await openImportedTask()
  await name.fill('Scheduled')
  await changeFakeClickUp(app!, { status: 'done' }, 'incoming1')
  await details.getByRole('button', { name: 'Refresh ClickUp task' }).click()
  await expect(details).toContainText(
    'Business status changed in ClickUp. Your title edit is not affected.'
  )
  await changeFakeClickUp(app!, { offline: true })
  await upload.click()
  await expect(details.getByRole('alert')).toContainText('Not uploaded')
  await details.locator('input[type=date]').fill('2026-11-12')
  await changeFakeClickUp(app!, { offline: false })
  await details.getByRole('button', { name: 'Upload again' }).click()
  await expect(details).toContainText('Title uploaded. Due date uploaded.')
  expect(await remoteTask()).toMatchObject({
    name: 'Scheduled',
    status: { status: 'done' },
    due_date: String(new Date('2026-11-12T04:00:00').getTime())
  })
})

test('ClickUp uploads a title and date together and preserves other fields', async () => {
  const { details, name, upload } = await openImportedTask()
  await name.fill('Scheduled task')
  const date = details.locator('input[type=date]')
  await date.fill('2026-11-12')
  await date.press('Tab')
  await expect(details.getByText('Draft for ClickUp \u00b7 Title, Due date')).toBeVisible()
  expect((await remoteTask()).due_date).toBeUndefined()
  expect((await remoteTask()).name).toBe('Imported task')
  await changeFakeClickUp(app!, { status: 'done' }, 'incoming1')
  await upload.press('Enter')
  await expect(upload).toHaveCount(0)
  await expect(date).toBeFocused()
  expect(await remoteTask()).toMatchObject({
    name: 'Scheduled task',
    due_date: String(new Date('2026-11-12T04:00:00').getTime()),
    status: { status: 'done' }
  })
})

test('ClickUp editors share local fields and upload only reviewed changes', async () => {
  const { details, name, description, upload, discard, status } = await openImportedTask()
  await expect(details.getByText('· ClickUp', { exact: true })).toBeVisible()
  await expect(description.locator('strong')).toHaveText('formatted')
  await expect(details.getByRole('img', { name: 'Assigned', exact: true })).toBeVisible()
  await expect(details.getByRole('img', { name: 'Priority', exact: true })).toBeVisible()
  await expect(details.getByRole('img', { name: 'Due date', exact: true })).toBeVisible()
  await expect(details.getByText('Alex', { exact: true })).toBeVisible()
  await expect(details.getByRole('combobox', { name: 'Priority', exact: true })).toHaveValue('High')
  await expect(details.getByRole('link', { name: 'Open in ClickUp' })).toHaveAttribute(
    'href',
    'https://app.clickup.com/t/incoming1'
  )
  await expect(upload).toHaveCount(0)
  await expect(discard).toHaveCount(0)
  await expect(status).toHaveValue('Open')
  const freshness = details.getByLabel('ClickUp task controls').getByRole('status')
  await expect(freshness).toHaveText(/^ClickUp: stale · Last refreshed: /)
  await expect(details.getByRole('button', { name: 'Update status', exact: true })).toHaveCount(0)
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'clickup-work-item.png')
  })
  await name.fill('Draft title')
  await description.fill('Draft description')
  await description.blur()
  expect(await remoteTask()).toMatchObject({
    name: 'Imported task',
    markdown_description: 'A **formatted** description'
  })
  await details.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect.poll(async () => (await savedItem()).assistanceMode).toBe(true)
  await expect(name).toHaveValue('Draft title')
  expect((await remoteTask()).name).toBe('Imported task')
  await changeFakeClickUp(
    app!,
    { name: 'Remote title', description: 'Remote **description**' },
    'incoming1'
  )
  await details.getByRole('button', { name: 'Refresh ClickUp task' }).click()
  await expect(freshness).toHaveText(/^ClickUp: current · Last refreshed: /)
  await expect(name).toHaveValue('Draft title')
  await expect(description).toHaveText('Draft description')
  await expect(details).toContainText('Description also changed in ClickUp.')
  await upload.click()
  await expect(details.getByRole('alert')).toContainText('Not uploaded')
  await expect(details.getByRole('button', { name: 'Copy my text' })).toBeVisible()
  await discard.click()
  await expect(name).toHaveValue('Remote title')
  await expect(description.locator('strong')).toHaveText('description')
  expect((await savedItem()).externalTask?.pendingEdit).toBeUndefined()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(description).toHaveText('Draft description')
  expect((await remoteTask()).name).toBe('Remote title')
  await discard.click()
  await name.fill('Uploaded title')
  await description.fill('Uploaded description')
  await upload.click()
  await expect(upload).toHaveCount(0)
  await expect.poll(async () => (await savedItem()).name).toBe('Uploaded title')
  const uploaded = await remoteTask()
  expect(uploaded.name).toBe('Uploaded title')
  expect(uploaded.markdown_description!.trim()).toBe('Uploaded description')
  // Start the metadata edits in a fresh ClickUp request window.
  await shiftMainClock(2)
  await status.click()
  await page.getByRole('option', { name: 'Building', exact: true }).click()
  await status.blur()
  await expect(upload).toBeEnabled()
  expect((await remoteTask()).status.status).toBe('open')
  const dueDate = details.locator('input[type="date"]')
  await dueDate.fill('2026-11-12')
  await dueDate.blur()
  await details.getByRole('button', { name: 'Assignees', exact: true }).click()
  await details.getByRole('textbox', { name: 'Search assignees', exact: true }).fill('Pat')
  await details.getByRole('checkbox', { name: 'Pat', exact: true }).check()
  await details.getByRole('button', { name: 'Assignees', exact: true }).click()
  const priority = details.getByRole('combobox', { name: 'Priority', exact: true })
  await priority.click()
  await page.getByRole('option', { name: 'Low', exact: true }).click()
  await priority.blur()
  const beforeUpload = await remoteTask()
  expect(beforeUpload.status.status).toBe('open')
  expect(beforeUpload.due_date).toBeUndefined()
  expect(beforeUpload.assignees.map(({ id }) => id)).toEqual([7])
  expect(beforeUpload.priority?.priority).toBe('high')
  await details.getByRole('button', { name: 'View changes' }).press('Enter')
  const review = details.getByRole('region', { name: 'ClickUp changes' })
  await expect(review).toContainText('Before: Alex')
  await expect(review).toContainText('After: Alex, Pat')
  await expect(review.getByRole('img', { name: 'Account', exact: true })).toBeVisible()
  await expect(review).toContainText('Visible to everyone with access to Team delivery')
  await review.getByRole('button', { name: 'Upload to ClickUp' }).press('Enter')
  await expect(priority).toBeFocused()
  await expect(details.getByText('Uploaded to ClickUp', { exact: true })).toHaveCount(1)
  await expect.poll(async () => (await remoteTask()).status.status).toBe('building')
  await expect(status).toHaveValue('Building')
  const uploadedMetadata = await remoteTask()
  expect(uploadedMetadata.status.status).toBe('building')
  expect(uploadedMetadata.due_date).toBe(String(new Date('2026-11-12T04:00:00').getTime()))
  expect(uploadedMetadata.assignees.map(({ id }) => id)).toEqual([7, 8])
  expect(uploadedMetadata.priority?.priority).toBe('low')
  await details.getByRole('button', { name: 'Assignees', exact: true }).click()
  await details.getByRole('button', { name: 'Clear assignees', exact: true }).click()
  await details.getByRole('button', { name: 'Assign me', exact: true }).click()
  await details.getByRole('button', { name: 'Assignees', exact: true }).click()
  await status.click()
  await page.getByRole('option', { name: 'Done', exact: true }).click()
  await status.blur()
  await name.fill('Content draft')
  await discard.click()
  await expect(status).toHaveValue('Building')
  await expect(details.getByRole('button', { name: 'Assignees', exact: true })).toContainText('Pat')
  await expect(name).toHaveValue('Uploaded title')
  await expect(upload).toHaveCount(0)
  await expect(details.getByRole('button', { name: 'Save metadata', exact: true })).toHaveCount(0)
  await expect(details.getByText(/Last successful refresh:/)).toHaveCount(0)
})

test('ClickUp drafts survive a failed upload on closing and follow a mapped stage', async () => {
  const { details, name, upload, status } = await openImportedTask()
  await name.fill('Rejected title')
  await changeFakeClickUp(app!, { offline: true })
  await page.getByRole('button', { name: 'Close Imported task', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Unuploaded tracker changes', exact: true })
  await dialog.getByRole('button', { name: 'Upload', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('ClickUp could not be reached')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(name).toHaveValue('Rejected title')
  await changeFakeClickUp(app!, { offline: false })
  await name.fill('Closing title')
  await page.getByRole('button', { name: 'Close Imported task', exact: true }).click()
  await dialog.getByRole('button', { name: 'Upload', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(details).toHaveCount(0)
  expect((await savedItem()).name).toBe('Closing title')
  await page.getByRole('button', { name: 'Expand E2E project', exact: true }).click()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: /Closing title/ })
    .press('Enter')
  await name.fill('Discarded title')
  await page.getByRole('button', { name: 'Close Closing title', exact: true }).click()
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(details).toHaveCount(0)
  expect((await savedItem()).name).toBe('Closing title')
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: /Closing title/ })
    .press('Enter')
  await status.click()
  await page.getByRole('option', { name: 'Done', exact: true }).click()
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const [{ id }] = state.workItems
    // An assisted Work Item moves only through its stages.
    await window.api.projects.request({
      action: 'editWorkItem',
      workItemId: id,
      assistanceMode: false,
      base: { assistanceMode: true }
    })
    const moved = await window.api.projects.request({
      action: 'moveWorkItem',
      workItemId: id,
      lifecycleState: 'implementing',
      itemOrder: { implementing: [id] }
    })
    if (!moved.ok) throw new Error(moved.error)
  })
  await expect(status).toBeDisabled()
  await expect(upload).toHaveCount(0)
  await details.getByRole('img', { name: 'ClickUp status', exact: true }).hover()
  await expect(page.getByRole('tooltip', { name: /controlled by the mapping/ })).toBeVisible()
  await name.fill('Mapped content edit')
  await upload.click()
  await expect(upload).toHaveCount(0)
  await expect.poll(async () => (await remoteTask()).name).toBe('Mapped content edit')
  // ClickUp learns the mapped status on the next refresh.
  expect((await remoteTask()).status.status).toBe('open')
  await details.getByRole('button', { name: 'Refresh ClickUp task' }).click()
  await expect.poll(async () => (await remoteTask()).status.status).toBe('building')
  await expect(status).toHaveValue('Building')
})

test('ClickUp project settings add and remove lists in a table and save independent mappings with a shared comment toggle', async () => {
  await createAndOpenProject()
  await page.setViewportSize({ width: 2000, height: 1400 })
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  if (!state.ok) throw new Error(state.error)
  await app!.evaluate(({ ipcMain }, projectId) => {
    const lists: TaskSourceBinding['lists'] = ['Alpha', 'Beta', 'Gamma'].map((name, index) => ({
      id: String((index + 1) * 100),
      name,
      statuses: ['open', 'building', 'done'],
      mappings: {}
    }))
    let binding: TaskSourceBinding | null = {
      vendor: 'clickup',
      accountId: 7,
      lists: lists.slice(0, 2),
      commentFallback: false
    }
    let rejectRemoval = true
    const snapshot = (): Extract<ClickUpReply, { ok: true }> => ({
      ok: true,
      account: { id: 7, name: 'Alex' },
      projects: [{ id: projectId, name: 'E2E project', binding, awaitsStageUpdateAnswer: false }],
      items: [
        {
          id: 'b09cc405-a24e-4c4a-8af4-a7ac22764f02',
          projectId,
          name: 'Imported task',
          description: '',
          task: {
            vendor: 'clickup',
            id: 'abc123',
            accountId: 7,
            listId: '100',
            listIds: ['100'],
            keptRoute: null,
            url: 'https://app.clickup.com/t/abc123',
            status: 'open',
            assignees: [{ id: 7, name: 'Alex' }],
            priority: null,
            dueDate: null,
            syncedAt: new Date().toISOString(),
            availability: 'assigned',
            notice: null,
            keptAssignment: null,
            touched: false,
            lastEvent: null,
            postedPRs: [],
            writeError: null
          }
        }
      ],
      publications: [],
      history: [],
      localItems: [],
      refreshError: null,
      nextRefreshAt: null
    })
    ipcMain.removeHandler('integrations:clickup')
    ipcMain.handle('integrations:clickup', (_event, request: ClickUpRequest) => {
      if (request.action === 'lists') {
        if (request.ids.includes('999')) return { ok: false, error: 'This List is unavailable.' }
        return { ...snapshot(), lists: lists.filter(({ id }) => request.ids.includes(id)) }
      }
      if (request.action === 'bind') {
        if (rejectRemoval && (request.binding?.lists.length ?? 0) < (binding?.lists.length ?? 0)) {
          rejectRemoval = false
          return { ok: false, error: 'Could not disconnect. Try again.' }
        }
        binding = request.binding
      }
      return snapshot()
    })
  }, state.projects[0].id)
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('ClickUp')
  const section = page.getByRole('region', { name: 'Project task source', exact: true })
  const table = section.getByRole('table', { name: 'Connected ClickUp lists' })
  await expect(table.getByRole('columnheader')).toHaveText([
    'Name',
    'ClickUp ID',
    'Imported tasks',
    'Actions'
  ])
  await expect(table.getByRole('row', { name: /Alpha/ }).getByRole('cell')).toHaveText([
    'Alpha',
    '100',
    '1',
    ''
  ])
  await expect(table.getByRole('row', { name: /Beta/ }).getByRole('cell')).toHaveText([
    'Beta',
    '200',
    '0',
    ''
  ])
  await section.getByRole('button', { name: 'Status mappings', exact: true }).click()
  const alpha = section.getByRole('group', { name: 'Alpha automatic status updates', exact: true })
  const beta = section.getByRole('group', { name: 'Beta automatic status updates', exact: true })
  await expect(alpha.getByRole('combobox')).toHaveCount(4)
  await alpha.getByRole('combobox', { name: 'Implementation', exact: true }).click()
  await page.getByRole('option', { name: 'Building', exact: true }).click()
  await beta.getByRole('combobox', { name: 'Review', exact: true }).click()
  await page.getByRole('option', { name: 'Done', exact: true }).click()
  await alpha.getByRole('checkbox').check()
  await expect(beta.getByRole('checkbox')).toBeChecked()
  await alpha.getByRole('button', { name: 'Save', exact: true }).click()
  const saved = async (): Promise<TaskSourceBinding | null> =>
    page.evaluate(async () => {
      const reply = await window.api.integrations.clickup.request({ action: 'state' })
      if (!reply.ok) throw new Error(reply.error)
      return reply.projects[0].binding
    })
  await expect.poll(async () => (await saved())?.lists[0].mappings.implementing).toBe('building')
  expect((await saved())?.commentFallback).toBe(true)
  expect((await saved())?.lists[1].mappings).toEqual({})
  await expect(beta.getByRole('combobox', { name: 'Review', exact: true })).toHaveValue('Done')
  await beta.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await saved())?.lists[1].mappings.review).toBe('done')
  await section.getByRole('button', { name: 'Add list', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Add ClickUp list', exact: true })
  const input = add.getByRole('textbox', { name: 'ClickUp List link or ID' })
  await input.fill('https://app.clickup.com/t/not-a-list')
  await expect(add.getByRole('button', { name: 'Add list', exact: true })).toBeDisabled()
  await input.fill('999')
  await add.getByRole('button', { name: 'Add list', exact: true }).click()
  await expect(add).toContainText('This List is unavailable.')
  await input.fill('https://app.clickup.com/123/v/li/300')
  await add.getByRole('button', { name: 'Add list', exact: true }).click()
  await expect(add).toHaveCount(0)
  await expect(table.getByRole('row')).toHaveCount(4)
  expect((await saved())?.lists[0].mappings.implementing).toBe('building')
  expect((await saved())?.lists[1].mappings.review).toBe('done')
  expect((await saved())?.commentFallback).toBe(true)
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await table.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'clickup-project-lists.png')
  })
  await alpha.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'clickup-project-mappings.png')
  })
  await table.getByRole('button', { name: 'Remove Beta', exact: true }).click()
  const remove = page.getByRole('dialog', { name: 'Remove Beta?', exact: true })
  await remove.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(table.getByRole('row')).toHaveCount(4)
  await table.getByRole('button', { name: 'Remove Beta', exact: true }).click()
  await remove.getByRole('button', { name: 'Remove list', exact: true }).click()
  await expect(remove.getByRole('alert')).toContainText('Could not disconnect')
  await remove.getByRole('button', { name: 'Remove list', exact: true }).click()
  await expect(remove).toHaveCount(0)
  await expect(table.getByRole('row')).toHaveCount(3)
  for (const name of ['Gamma', 'Alpha']) {
    await table.getByRole('button', { name: `Remove ${name}`, exact: true }).click()
    await page
      .getByRole('dialog', { name: `Remove ${name}?`, exact: true })
      .getByRole('button', { name: 'Remove list', exact: true })
      .click()
  }
  await expect(table).toContainText('No Lists connected.')
  expect(await saved()).toBeNull()
  await expect(section.getByRole('button', { name: 'Disconnect task source' })).toHaveCount(0)
})

test('GitHub Issues journey connects upstream, browses and imports reviewed work, and edits native metadata', async () => {
  test.setTimeout(90_000)
  const repository = await createRepository()
  git(repository, 'remote', 'add', 'upstream', 'https://github.com/team/upstream.git')
  await createWorkItem('Local work beside GitHub Issues', repository)
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Work Item options', exact: true })
    .click()
  await expect(page.getByRole('menuitem', { name: 'New Work Item', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'From ClickUp', exact: true })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'From GitHub', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'New Work Item', exact: true }).click()
  const newItem = page.getByRole('dialog', { name: 'New Work Item', exact: true })
  await expect(newItem).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(newItem).toHaveCount(0)
  await installFakeGitHub(app!, {
    repository: {
      id: 42,
      name: 'upstream',
      owner: { login: 'team' },
      default_branch: 'main',
      permissions: { push: false }
    },
    issues: [
      {
        number: 12,
        title: 'Incoming GitHub work',
        body: 'Reviewed Issue scope',
        state: 'open',
        html_url: 'https://github.com/team/upstream/issues/12',
        labels: [{ name: 'bug' }],
        assignees: [{ id: 7, login: 'alex' }]
      }
    ],
    bare: repository,
    pullRequests: [
      {
        node_id: 'PR_42',
        number: 42,
        title: 'Improve the button',
        body: 'Closes #12',
        html_url: 'https://github.com/team/upstream/pull/42',
        state: 'open',
        draft: false,
        merged_at: null,
        head: { ref: 'feature', sha: 'a'.repeat(40), repo: { id: 42 } },
        base: { ref: 'main', repo: { id: 42 } }
      }
    ]
  })
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('GitHub Issues')
  const settings = page.getByRole('region', { name: 'GitHub Issues settings', exact: true })
  for (const name of [
    'Repositories',
    'Progress labels',
    'Import Issue',
    'Export Work Items as Issues'
  ]) {
    await expect(settings.getByRole('region', { name, exact: true })).toBeVisible()
  }
  await settings.getByRole('button', { name: 'Load repository remotes', exact: true }).click()
  const repositories = settings.getByRole('combobox', { name: 'Issue repositories', exact: true })
  await expect(repositories).toBeEnabled()
  await settings.locator('.mantine-MultiSelect-input').click()
  await page.getByRole('option', { name: 'team/upstream (upstream)', exact: true }).click()
  await page.keyboard.press('Escape')
  const repositoryPill = settings.locator('.mantine-MultiSelect-pill')
  await expect(repositoryPill.locator('.mantine-Pill-label')).toHaveText('team/upstream (upstream)')
  const pillColors = await repositoryPill.evaluate((pill) => ({
    foreground: getComputedStyle(pill.querySelector('.mantine-Pill-label')!).color,
    background: getComputedStyle(pill).backgroundColor
  }))
  expect(pillColors.foreground, JSON.stringify(pillColors)).not.toBe(pillColors.background)
  await settings.getByRole('button', { name: 'Save Issue repositories', exact: true }).click()
  await expect(settings.getByText('team/upstream', { exact: true })).toBeVisible()
  const progress = settings.getByRole('region', { name: 'Progress labels', exact: true })
  await expect(progress.getByLabel('Planning', { exact: true })).toBeHidden()
  await progress.locator('summary').click()
  await expect(progress.getByLabel('Planning', { exact: true })).toBeVisible()
  await progress.locator('summary').click()
  const exporting = settings.getByRole('region', {
    name: 'Export Work Items as Issues',
    exact: true
  })
  await expect(
    exporting.getByRole('table', { name: 'Published work items', exact: true })
  ).toBeVisible()
  await expect(exporting.getByLabel('Local Work Items to publish')).toHaveCount(0)
  await exporting.getByRole('button', { name: 'Publish work items', exact: true }).click()
  const publication = page.getByRole('dialog', { name: 'Publish work items', exact: true })
  await expect(publication.getByLabel('Local Work Items to publish')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(publication).toHaveCount(0)
  await settings.screenshot({
    path: join(process.cwd(), 'output/playwright/github-issues-settings.png')
  })
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  const board = page.getByRole('main')
  await expect(
    board.getByRole('button', { name: 'Browse and import Issues', exact: true })
  ).toHaveCount(0)
  await board.getByRole('button', { name: 'Work Item options', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'From ClickUp', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'From GitHub', exact: true }).click()
  const browser = page.getByRole('dialog', { name: 'Import GitHub Issue', exact: true })
  await expect(
    browser.getByText('#12 \u00b7 Incoming GitHub work \u00b7 open', { exact: true })
  ).toBeVisible()
  await browser.getByLabel('Search Issues', { exact: true }).fill('button')
  await browser.getByRole('button', { name: 'Search', exact: true }).click()
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  if (!state.ok) throw new Error(state.error)
  await new GitHubStore(userData).update((doc) => ({
    ...doc,
    projects: {
      ...doc.projects,
      [state.projects[0].id]: {
        accountId: 7,
        remote: 'upstream',
        repositoryId: 42,
        owner: 'team',
        repository: 'upstream',
        baseBranch: 'main',
        mergeMethod: 'squash',
        autoMerge: false,
        pushTimeoutMinutes: 10
      }
    }
  }))
  await browser.getByRole('button', { name: 'Preview Issue #12', exact: true }).click()
  const preview = browser.getByLabel('GitHub Issues linking preview', { exact: true })
  await expect(preview).toContainText('Reviewed Issue scope')
  await expect(preview.getByLabel('Import source')).toContainText('alex')
  await expect(preview.getByLabel('Import source')).toContainText('team/upstream')
  await expect(preview.getByText('#12', { exact: true })).toBeVisible()
  await expect(preview).not.toContainText('42_12')
  await expect(preview.getByText('Suggested stage', { exact: true })).toBeVisible()
  await expect(preview.getByText('Review', { exact: true })).toBeVisible()
  await expect(preview.getByRole('link', { name: /#42/ })).toBeHidden()
  await expect(preview.getByLabel('Labels')).toContainText('bug')
  await preview.getByText('Show evidence').click()
  await expect(preview.getByRole('link', { name: /#42/ })).toHaveAttribute(
    'href',
    'https://github.com/team/upstream/pull/42'
  )
  await preview.getByText('Show evidence').click()
  await preview.screenshot({ path: 'output/issue-after.png' })
  const importButton = preview.getByRole('button', { name: 'Import reviewed task', exact: true })
  await expect(importButton).toBeDisabled()
  await preview.getByRole('checkbox').check()
  await importButton.click()
  await expect(browser).toHaveCount(0)
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await board.getByRole('button', { name: 'Work Item options', exact: true }).click()
  await page.getByRole('menuitem', { name: 'From GitHub', exact: true }).click()
  await expect(
    browser.getByText('#12 \u00b7 Incoming GitHub work \u00b7 open \u00b7 Imported', {
      exact: true
    })
  ).toBeVisible()
  await expect(
    browser.getByRole('button', { name: 'Issue #12 is already imported', exact: true })
  ).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(browser).toHaveCount(0)
  await page.getByRole('main').getByText('Incoming GitHub work', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  await expect(details.getByText('\u00b7 GitHub Issues', { exact: true })).toBeVisible()
  await expect(details.getByRole('combobox', { name: 'Priority', exact: true })).toHaveCount(0)
  await expect(details.locator('input[type="date"]')).toHaveCount(0)
  await details.getByRole('textbox', { name: 'Name', exact: true }).fill('Reviewed GitHub title')
  await expect(details.getByText('Draft for GitHub \u00b7 Title')).toBeVisible()
  await details.getByRole('button', { name: 'View changes' }).press('Enter')
  const review = details.getByRole('region', { name: 'GitHub changes' })
  await expect(review).toContainText('Before: Incoming GitHub work')
  await expect(review).toContainText('After: Reviewed GitHub title')
  await expect(review).toContainText('team/upstream')
  await review.getByRole('button', { name: 'Upload to GitHub' }).press('Enter')
  await expect(details.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused()
  await expect(review).toHaveCount(0)
  await expect(details.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Reviewed GitHub title'
  )
  await expect
    .poll(async () => {
      const state = await page.evaluate(() =>
        window.api.integrations.githubIssues.request({ action: 'state' })
      )
      return state.ok && state.items[0].name
    })
    .toBe('Reviewed GitHub title')
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/github-issues-journey.png')
  })
})

test('ClickUp timeline records status and PR comment separately and retries failed or unconfirmed entries', async () => {
  test.setTimeout(90_000)
  await createAndOpenProject()
  await installFakeClickUp(app!, {
    name: 'Timeline task',
    markdown_description: 'Track updates in the timeline.'
  })
  await importFakeClickUpTask(page, 'incoming1', { review: 'building', completed: 'done' }, true)

  // Attach a branch and linked pull request so commentFallback posts its link.
  const prUrl = 'https://github.com/octocat/repo/pull/42'
  await closeApp()
  const persistence = new PersistenceService(userData)
  const loaded = await persistence.load()
  if (!loaded.ok) throw new Error(loaded.error.message)
  const project = loaded.value.projects[0]
  const workItem = loaded.value.workItems[0]
  const saved = await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === workItem.id
          ? {
              ...item,
              assistanceMode: false,
              workspace: {
                branch: 'cubit/timeline-task',
                sourceBranch: 'main',
                baseCommit: 'a'.repeat(40)
              }
            }
          : item
      )
    }
  }))
  if (!saved.ok) throw new Error(saved.error.message)
  await new GitHubStore(userData).update((doc) => ({
    ...doc,
    projects: {
      ...doc.projects,
      [project.id]: {
        accountId: 7,
        remote: 'origin',
        repositoryId: 5,
        owner: 'octocat',
        repository: 'repo',
        baseBranch: 'main',
        mergeMethod: 'squash',
        autoMerge: false,
        pushTimeoutMinutes: 10
      }
    },
    workItems: {
      ...doc.workItems,
      [workItem.id]: {
        projectId: project.id,
        repositoryId: 5,
        number: 42,
        cached: {
          number: 42,
          title: 'Timeline task PR',
          body: 'Summary',
          url: prUrl,
          state: 'open',
          draft: false,
          headBranch: 'cubit/timeline-task',
          headCommit: 'a'.repeat(40),
          baseBranch: 'main',
          mergeState: null,
          autoMerge: false,
          syncedAt: new Date().toISOString()
        }
      }
    }
  }))
  await launchApp()
  await installFakeClickUp(app!, {
    name: 'Timeline task',
    markdown_description: 'Track updates in the timeline.'
  })
  await page.getByRole('main').getByText('Timeline task', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  const timeline = page.getByRole('region', { name: 'Work item timeline', exact: true })

  // Move to Review while ClickUp loses the answer after saving the PR comment.
  await changeFakeClickUp(app!, { commentTimeout: true }, 'incoming1')
  await page.evaluate(async (id) => {
    const moved = await window.api.projects.request({
      action: 'moveWorkItem',
      workItemId: id,
      lifecycleState: 'review',
      itemOrder: { review: [id] }
    })
    if (!moved.ok) throw new Error(moved.error)
  }, workItem.id)
  await details.getByRole('button', { name: 'Refresh ClickUp task' }).click()

  // Two separate entries: status Sent (open -> building) and PR comment Not confirmed.
  await expect(timeline).toContainText('Task Progress Update')
  await expect(timeline).toContainText('open → building')
  await expect(timeline).toContainText('Sent')
  await expect(timeline).toContainText('Pull Request Comment')
  await expect(timeline).toContainText('Not confirmed')
  await expect(timeline.getByRole('link', { name: prUrl, exact: true })).toBeVisible()
  expect(await readFakeClickUpUpdates(app!)).toEqual([{ status: 'building' }])
  expect(await readFakeClickUpComments(app!, 'incoming1')).toHaveLength(1)

  // Retry the unconfirmed comment: reads comments first, leaves 1 comment, updates entry to Posted.
  await changeFakeClickUp(app!, { commentTimeout: false }, 'incoming1')
  await timeline.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(timeline).toContainText('Posted')
  await expect(timeline.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0)
  expect(await readFakeClickUpUpdates(app!)).toEqual([{ status: 'building' }])
  expect(await readFakeClickUpComments(app!, 'incoming1')).toHaveLength(1)

  // Entries persist across restart (the Work Item tab is restored automatically).
  await closeApp()
  await launchApp()
  await installFakeClickUp(app!, {
    name: 'Timeline task',
    markdown_description: 'Track updates in the timeline.',
    status: { status: 'building' }
  })
  const reopenedTimeline = page.getByRole('region', { name: 'Work item timeline', exact: true })
  await expect(reopenedTimeline).toContainText('open → building')
  await expect(reopenedTimeline).toContainText('Posted')
})

test('ClickUp asks once per Project before a stage change updates the task without a refresh', async () => {
  test.setTimeout(90_000)
  await createAndOpenProject()
  await installFakeClickUp(app!, { name: 'Permitted task' })
  await importFakeClickUpTask(page, 'incoming1', {})
  const openMappings = async (): Promise<Locator> => {
    await page.getByRole('button', { name: 'Edit project', exact: true }).click()
    await openProjectSection('ClickUp')
    const section = page.getByRole('region', { name: 'Project task source', exact: true })
    await section.getByRole('button', { name: 'Status mappings', exact: true }).click()
    return section
  }
  const move = (stage: 'implementing' | 'review'): Promise<void> =>
    page.evaluate(async (lifecycleState) => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      const [{ id, assistanceMode }] = state.workItems
      await window.api.projects.request({
        action: 'editWorkItem',
        workItemId: id,
        assistanceMode: false,
        base: { assistanceMode }
      })
      const moved = await window.api.projects.request({
        action: 'moveWorkItem',
        workItemId: id,
        lifecycleState,
        itemOrder: { [lifecycleState]: [id] }
      })
      if (!moved.ok) throw new Error(moved.error)
    }, stage)

  let section = await openMappings()
  const question = page.getByText('Update ClickUp right after each stage change in E2E project?')
  await expect(question).toHaveCount(0)
  const map = async (stage: string, status: string): Promise<void> => {
    await section.getByRole('combobox', { name: stage, exact: true }).click()
    await page.getByRole('option', { name: status, exact: true }).click()
  }
  await map('Implementation', 'Building')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(question).toBeVisible()
  const permission = section.getByRole('group', { name: 'When E2E project updates ClickUp' })
  await expect(permission.getByRole('listitem')).toHaveText(['Implementation → Building'])
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await permission.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'clickup-update-permission.png')
  })

  // Without an answer the update waits, and the notices ask the same question.
  await move('implementing')
  await page.getByRole('button', { name: 'ClickUp notices (1)', exact: true }).click()
  await expect(question).toHaveCount(2)
  await page.keyboard.press('Escape')
  expect(await readFakeClickUpUpdates(app!)).toEqual([])
  await permission.getByRole('button', { name: 'Send right away', exact: true }).click()
  await expect(question).toHaveCount(0)
  await expect(page.getByRole('button', { name: /ClickUp notices/ })).toHaveCount(0)

  // A further stage is only named.
  await map('Review', 'Done')
  await expect(section.getByText(/Saving also sends .*Review → Done/)).toBeVisible()
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(section.getByText(/Saving also sends/)).toHaveCount(0)
  await expect(question).toHaveCount(0)

  await closeApp()
  await launchApp()
  await installFakeClickUp(app!, { name: 'Permitted task' })
  await move('review')
  await expect.poll(() => readFakeClickUpUpdates(app!)).toEqual([{ status: 'done' }])
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  section = await openMappings()
  await expect(
    section.getByText('Mapped statuses are sent right after a Work Item changes stage.')
  ).toBeVisible()
  await expect(section.getByRole('button', { name: 'Send right away', exact: true })).toHaveCount(0)
})
