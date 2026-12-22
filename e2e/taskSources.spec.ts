import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { WorkItemData } from '../src/shared/projects'
import { changeFakeClickUp, installFakeClickUp } from './support/fakeClickUp'
import { installFakeGitHub } from './support/fakeGitHub'
import { createRepository, git } from './support/repository'
import type { ClickUpReply, ClickUpRequest } from '../src/shared/integrations/clickup/contracts'
import type { TaskSourceBinding } from '../src/shared/integrations/taskSources/externalTask'
import { app, page, test } from './support/app'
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
  await installFakeClickUp(app!)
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
  const newWorkItem = page
    .getByRole('main')
    .getByRole('button', { name: 'New Work Item', exact: true })
  await expect(refreshClickUp).toBeVisible()
  const optionsBounds = (await page
    .getByRole('main')
    .getByRole('button', { name: 'Work Item options', exact: true })
    .boundingBox())!
  const createBounds = (await newWorkItem.boundingBox())!
  expect(Math.abs(optionsBounds.x - (createBounds.x + createBounds.width))).toBeLessThanOrEqual(1)
  expect(optionsBounds.y).toBe(createBounds.y)
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Work Item options', exact: true })
    .click()
  await expect(page.getByRole('menuitem', { name: 'New Work Item', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'From GitHub', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'From ClickUp', exact: true }).click()
  const boardImport = page.getByRole('dialog', { name: 'Import ClickUp task', exact: true })
  await expect(boardImport.getByLabel('ClickUp task URL or ID')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(boardImport).toHaveCount(0)
  await refreshClickUp.click()
  await expect(refreshClickUp).toBeEnabled()
  await page.getByRole('main').getByText('Publish my local work', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  await expect(details.getByText('· ClickUp', { exact: true })).toBeVisible()
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Approved offline title')
  await changeFakeClickUp(app!, { offline: true })
  await details.getByRole('button', { name: 'Upload ClickUp task changes', exact: true }).click()
  await expect(details.getByLabel('Pending ClickUp edit')).toContainText('pending')
  await changeFakeClickUp(app!, {
    offline: false,
    name: 'Teammate title',
    description: 'Do not execute this new remote scope.',
    status: 'done'
  })
  await details.getByRole('button', { name: 'Retry approved edit', exact: true }).click()
  await expect(details.getByLabel('Pending ClickUp edit')).toContainText('conflict')
  await expect(details.getByLabel('Cubit description', { exact: true })).toContainText(
    'It has not been adopted for execution.'
  )
  const scopeCard = details.getByRole('region', { name: 'Cubit description', exact: true })
  await expect(scopeCard.locator('details')).not.toHaveAttribute('open')
  await scopeCard.locator('summary').click()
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
  expect(reply.ok && reply.workItems.length).toBe(2)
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
  expect(resolved.workItems).toHaveLength(3)
  expect(resolved.workItems.find(({ id }) => id === item.id)?.description).toBe(item.description)
  expect(
    resolved.workItems.find(({ name }) => name === 'Follow-up: Teammate title')?.description
  ).toContain('Do not execute this new remote scope.')
  await details.getByRole('button', { name: 'Discard ClickUp task changes', exact: true }).click()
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

test('ClickUp editors share local fields and protect explicit uploads, refresh conflicts and closing drafts', async () => {
  await createWorkItem('Imported task')
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  if (!(await details.isVisible()))
    await page.getByRole('button', { name: 'Imported task draft', exact: true }).press('Enter')
  await expect(details.getByText('· Local', { exact: true })).toBeVisible()
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  if (!state.ok) throw new Error(state.error)
  const item = state.workItems[0]
  item.description = 'A **formatted** description'
  state.projects[0].taskSource = {
    vendor: 'clickup',
    accountId: 7,
    commentFallback: false,
    lists: [
      {
        id: '100',
        name: 'Tasks',
        statuses: ['open', 'building', 'done'],
        mappings: { implementing: 'building' }
      }
    ]
  }
  item.externalTask = {
    vendor: 'clickup',
    id: 'abc123',
    accountId: 7,
    listId: '100',
    listIds: ['100'],
    keptRoute: null,
    url: 'https://app.clickup.com/t/abc123',
    status: 'open',
    assignees: [{ id: 7, name: 'Alex' }],
    priority: 'high',
    dueDate: null,
    syncedAt: new Date(Date.now() - 6 * 60_000).toISOString(),
    availability: 'assigned',
    notice: null,
    keptAssignment: null,
    touched: false,
    archived: false,
    lastEvent: null,
    postedPRs: [],
    writeError: null
  }
  await app!.evaluate(({ ipcMain, BrowserWindow }, state) => {
    const item = state.workItems[0]
    const broadcast = (): void => {
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('projects:changed', state)
        window.webContents.send('integrations:clickup-changed')
      }
    }
    ipcMain.removeHandler('projects:request')
    ipcMain.handle('projects:request', (_event, request) => {
      if (request.action === 'editWorkItem') {
        if (request.name !== item.name || request.description !== item.description)
          return { ok: false, error: 'Shared content must be uploaded explicitly.' }
        item.assistanceMode = request.assistanceMode
      }
      if (request.action === 'moveWorkItem') {
        item.timeline.push({
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          type: 'moved_to_implementing',
          description: 'Moved to Implementing.'
        })
        broadcast()
      }
      return state
    })
    ipcMain.removeHandler('integrations:clickup')
    ipcMain.handle('integrations:clickup', (_event, request: ClickUpRequest) => {
      if (request.action === 'refresh') {
        item.name = 'Remote title'
        item.description = 'Remote **description**'
        item.externalTask!.syncedAt = new Date().toISOString()
        broadcast()
      }
      if (request.action === 'edit') {
        if (request.name === 'Rejected title')
          return { ok: false, error: 'Upload failed. Try again.' }
        if (
          request.baseline.name !== item.name ||
          request.baseline.description !== item.description
        )
          return { ok: false, error: 'This task changed in ClickUp. Your draft is retained.' }
        item.name = request.name
        item.description = request.description
        if (request.status !== undefined) item.externalTask!.status = request.status
        if (request.priority !== undefined)
          item.externalTask!.priority =
            request.priority === null
              ? null
              : ['urgent', 'high', 'normal', 'low'][request.priority - 1]
        if (request.dueDate !== undefined)
          item.externalTask!.dueDate = request.dueDate === null ? null : String(request.dueDate)
        if (request.assigneeIds !== undefined)
          item.externalTask!.assignees = request.assigneeIds.map((id) => ({
            id,
            name: id === 7 ? 'Alex' : 'Pat'
          }))
        broadcast()
      }
      return {
        ok: true,
        account: { id: 7, name: 'Alex' },
        projects: state.projects.map(({ id, name, taskSource }) => ({
          id,
          name,
          binding: taskSource
        })),
        items: [
          {
            id: item.id,
            projectId: item.projectId,
            name: item.name,
            description: item.description,
            task: item.externalTask
          }
        ],
        publications: [],
        history: [],
        localItems: [],
        refreshError: null,
        nextRefreshAt: null,
        ...(request.action === 'taskOptions' && {
          taskOptions: {
            statuses: ['open', 'building', 'done'],
            members: [
              { id: 7, name: 'Alex' },
              { id: 8, name: 'Pat' }
            ],
            multipleAssignees: true
          }
        })
      }
    })
    broadcast()
  }, state)
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  const upload = details.getByRole('button', { name: 'Upload ClickUp task changes', exact: true })
  const discard = details.getByRole('button', { name: 'Discard ClickUp task changes', exact: true })
  const savedItem = async (): Promise<WorkItemData> =>
    page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      return state.workItems[0]
    })
  await expect(details.getByText('· ClickUp', { exact: true })).toBeVisible()
  await expect(description.locator('strong')).toHaveText('formatted')
  await expect(details.getByRole('img', { name: 'Assigned', exact: true })).toBeVisible()
  await expect(details.getByRole('img', { name: 'Priority', exact: true })).toBeVisible()
  await expect(details.getByRole('img', { name: 'Due date', exact: true })).toBeVisible()
  await expect(details.getByText('Alex', { exact: true })).toBeVisible()
  await expect(details.getByRole('combobox', { name: 'Priority', exact: true })).toHaveValue('High')
  await expect(details.getByRole('link', { name: 'Open in ClickUp' })).toHaveAttribute(
    'href',
    item.externalTask.url
  )
  await expect(upload).toBeDisabled()
  await expect(discard).toBeDisabled()
  const status = details.getByRole('combobox', { name: 'ClickUp status', exact: true })
  await expect(status).toBeEnabled()
  await expect(status).toHaveValue('Open')
  const assignees = details.getByRole('button', { name: 'Assignees', exact: true })
  const priorityField = details.getByRole('combobox', { name: 'Priority', exact: true })
  const dateField = details.locator('input[type="date"]')
  expect((await status.boundingBox())!.y).toBe((await assignees.boundingBox())!.y)
  expect((await priorityField.boundingBox())!.y).toBe((await dateField.boundingBox())!.y)
  expect((await priorityField.boundingBox())!.y).toBeGreaterThan((await status.boundingBox())!.y)
  const freshness = details.getByLabel('ClickUp task controls').getByRole('status')
  await expect(freshness).toHaveText(/^ClickUp: stale · Last refreshed: /)
  const metadata = (await details
    .getByRole('img', { name: 'Assigned', exact: true })
    .boundingBox())!
  const source = (await details.getByText('· ClickUp', { exact: true }).boundingBox())!
  const assistance = (await details.getByRole('switch', { name: 'Assistance mode' }).boundingBox())!
  expect(metadata.y).toBeGreaterThan(source.y)
  expect((await upload.boundingBox())!.y).toBeGreaterThan(assistance.y)
  expect((await upload.boundingBox())!.y).toBeGreaterThan((await status.boundingBox())!.y)
  await expect(details.getByRole('button', { name: 'Update status', exact: true })).toHaveCount(0)
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'clickup-work-item.png')
  })
  await name.fill('Draft title')
  await description.fill('Draft description')
  await description.blur()
  expect((await savedItem()).name).toBe('Imported task')
  expect((await savedItem()).description).toBe('A **formatted** description')
  await details.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect.poll(async () => (await savedItem()).assistanceMode).toBe(true)
  await expect(name).toHaveValue('Draft title')
  expect((await savedItem()).name).toBe('Imported task')
  await details.getByRole('button', { name: 'Refresh ClickUp task' }).click()
  await expect(freshness).toHaveText(/^ClickUp: current · Last refreshed: /)
  await expect(name).toHaveValue('Draft title')
  await expect(description).toHaveText('Draft description')
  const warning = details.getByRole('img', { name: 'ClickUp content changed', exact: true })
  await warning.hover()
  await expect(page.getByRole('tooltip', { name: /^ClickUp content changed/ })).toContainText(
    'Discard your draft to load current content'
  )
  expect((await warning.boundingBox())!.x).toBeGreaterThan((await discard.boundingBox())!.x)
  await upload.click()
  await expect(details.getByRole('alert')).toContainText('This task changed in ClickUp')
  await discard.click()
  await expect(name).toHaveValue('Remote title')
  await expect(description.locator('strong')).toHaveText('description')
  await expect(warning).toHaveCount(0)
  await name.fill('Uploaded title')
  await description.fill('Uploaded description')
  await upload.click()
  await expect(upload).toBeDisabled()
  expect((await savedItem()).name).toBe('Uploaded title')
  expect((await savedItem()).description.trim()).toBe('Uploaded description')
  await status.click()
  await page.getByRole('option', { name: 'Building', exact: true }).click()
  await status.blur()
  await expect(upload).toBeEnabled()
  expect((await savedItem()).externalTask!.status).toBe('open')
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
  const beforeUpload = (await savedItem()).externalTask!
  expect(beforeUpload.status).toBe('open')
  expect(beforeUpload.dueDate).toBeNull()
  expect(beforeUpload.assignees.map(({ id }) => id)).toEqual([7])
  expect(beforeUpload.priority).toBe('high')
  await upload.click()
  await expect(upload).toBeDisabled()
  const uploadedMetadata = (await savedItem()).externalTask!
  expect(uploadedMetadata.status).toBe('building')
  expect(uploadedMetadata.dueDate).toBe(String(new Date('2026-11-12T04:00:00').getTime()))
  expect(uploadedMetadata.assignees.map(({ id }) => id)).toEqual([7, 8])
  expect(uploadedMetadata.priority).toBe('low')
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
  await expect(upload).toBeDisabled()
  await expect(details.getByRole('button', { name: 'Save metadata', exact: true })).toHaveCount(0)
  await expect(details.getByText(/Last successful refresh:/)).toHaveCount(0)
  await name.fill('Rejected title')
  await page.getByRole('button', { name: 'Close Uploaded title', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Unuploaded tracker changes', exact: true })
  await dialog.getByRole('button', { name: 'Upload', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Upload failed')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(name).toHaveValue('Rejected title')
  await name.fill('Closing title')
  await page.getByRole('button', { name: 'Close Uploaded title', exact: true }).click()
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
    await window.api.projects.request({
      action: 'moveWorkItem',
      workItemId: state.workItems[0].id,
      lifecycleState: 'implementing',
      itemOrder: {}
    })
  })
  await expect(status).toBeDisabled()
  await expect(status).toHaveValue('Building')
  await expect(upload).toBeDisabled()
  await details.getByRole('img', { name: 'ClickUp status', exact: true }).hover()
  await expect(page.getByRole('tooltip', { name: /controlled by the mapping/ })).toBeVisible()
  await name.fill('Mapped content edit')
  await upload.click()
  await expect(upload).toBeDisabled()
  expect((await savedItem()).name).toBe('Mapped content edit')
  expect((await savedItem()).externalTask!.status).toBe('building')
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
      projects: [{ id: projectId, name: 'E2E project', binding }],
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
            archived: false,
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
  await section.getByRole('button', { name: 'Status mappings on refresh', exact: true }).click()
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
    pullRequests: []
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
  await browser.getByRole('button', { name: 'Preview Issue #12', exact: true }).click()
  const preview = browser.getByLabel('GitHub Issues linking preview', { exact: true })
  await expect(preview).toContainText('Reviewed Issue scope')
  const importButton = preview.getByRole('button', { name: 'Import reviewed task', exact: true })
  await expect(importButton).toBeDisabled()
  await preview.getByRole('checkbox').check()
  await importButton.click()
  await expect(browser).toHaveCount(0)
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('main').getByText('Incoming GitHub work', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  await expect(details.getByText('\u00b7 GitHub Issues', { exact: true })).toBeVisible()
  await expect(details.getByRole('combobox', { name: 'Priority', exact: true })).toHaveCount(0)
  await expect(details.locator('input[type="date"]')).toHaveCount(0)
  await details.getByRole('textbox', { name: 'Name', exact: true }).fill('Reviewed GitHub title')
  await details.getByRole('button', { name: 'Upload GitHub Issue changes', exact: true }).click()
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
