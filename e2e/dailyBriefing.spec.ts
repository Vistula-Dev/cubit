import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import type { WorkItemData } from '../src/shared/projects'
import { createWorkItemTimelineEntry } from '../src/shared/workItems/workItemTimeline'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { createRepository } from './support/repository'
import {
  continueTomorrow,
  createAndOpenProject,
  openBriefingMenu,
  startPermissionConversation
} from './support/steps'

const part = (name: 'Yesterday' | 'Today', window: Page = page): Locator =>
  window.getByRole('region', { name, exact: true })
const bell = (count: number): Locator =>
  page.getByRole('button', { name: `Inbox, ${count} open`, exact: true })
const briefingTab = (): Locator => page.getByRole('tab', { name: 'Daily briefing', exact: true })

async function widenWindow(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
}

/** Saves two Projects with a Work Item each: one merged now, the other with a check failed now. */
async function saveMergeAndFailedCheck(): Promise<void> {
  const repositories = [await createRepository({}, 'merged'), await createRepository({}, 'failed')]
  await page.evaluate(async (repositories) => {
    for (const [index, repositoryLocation] of repositories.entries()) {
      const created = await window.api.projects.request({
        action: 'create',
        name: ['Website', 'Mobile app'][index],
        description: '',
        color: 'var(--color-project-1)',
        repositoryLocation
      })
      if (!created.ok) throw new Error(created.error)
      const item = await window.api.projects.request({
        action: 'createWorkItem',
        projectId: created.project.id,
        name: ['Add search', 'Fix login'][index],
        description: '',
        assistanceMode: false,
        lifecycleState: 'review'
      })
      if (!item.ok) throw new Error(item.error)
    }
  }, repositories)
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const state = JSON.parse(await readFile(path, 'utf8')) as { workItems: WorkItemData[] }
  const now = new Date().toISOString()
  const check = { id: randomUUID(), name: 'test', script: 'pnpm test' }
  state.workItems
    .find(({ name }) => name === 'Add search')!
    .timeline.push(
      createWorkItemTimelineEntry({
        type: 'pull_request_merged',
        description: 'Pull Request Merged (#42).',
        payload: { repositoryId: 5, number: 42, state: 'merged', draft: false }
      }),
      createWorkItemTimelineEntry({
        type: 'task_completed',
        description: 'Task completed after pull request merge.'
      })
    )
  state.workItems
    .find(({ name }) => name === 'Fix login')!
    .timeline.push(
      createWorkItemTimelineEntry({
        type: 'checks_started',
        description: 'Checks started.',
        payload: [check]
      }),
      createWorkItemTimelineEntry({
        type: 'check_failed',
        description: 'Check failed.',
        payload: {
          checkId: check.id,
          name: check.name,
          command: check.script,
          workingDirectory: repositories[1],
          startedAt: now,
          finishedAt: now,
          exitCode: 1,
          stdout: '',
          stderr: '1 test failed',
          outcome: 'fail'
        }
      })
    )
  await writeFile(path, JSON.stringify(state))
  await launchApp()
}

test('the briefing shows a new day after midnight, links open requests once and changes no count', async () => {
  await widenWindow()
  await openBriefingMenu()
  await expect(part('Yesterday')).toContainText('Nothing happened yesterday')
  await expect(part('Today')).toContainText('Nothing planned for today')

  await startPermissionConversation(1)
  await startPermissionConversation(2)
  await expect(bell(2)).toBeVisible()
  await expect(part('Today').getByRole('button')).toHaveCount(2)
  await expect(part('Yesterday')).toContainText('Nothing happened yesterday')

  await continueTomorrow()
  await expect(part('Yesterday').getByRole('listitem')).toHaveCount(2)
  await expect(part('Yesterday').getByRole('button')).toHaveCount(0)
  await expect(part('Yesterday').getByText('Still open under Today')).toHaveCount(2)
  await expect(part('Today').getByRole('list', { name: 'E2E project 1' })).toBeVisible()
  await expect(part('Today').getByRole('button')).toHaveCount(2)
  await expect(bell(2)).toBeVisible()

  await part('Today').getByRole('list', { name: 'E2E project 1' }).getByRole('button').click()
  await expect(page.getByRole('button', { name: 'Allow once', exact: true })).toBeVisible()
  await expect(bell(2)).toBeVisible()

  await bell(2).click()
  const popover = page.getByRole('dialog', { name: 'Inbox', exact: true })
  await popover.getByRole('button', { name: 'Daily briefing', exact: true }).click()
  await expect(popover).toHaveCount(0)
  await expect(briefingTab()).toHaveCount(1)
  await expect(briefingTab()).toHaveAttribute('aria-selected', 'true')
})

test('a merge, a failed check and a permission request of yesterday are grouped by Project', async () => {
  await saveMergeAndFailedCheck()
  await page.setViewportSize({ width: 1200, height: 900 })
  await startPermissionConversation(1)
  await expect(bell(1)).toBeVisible()
  await continueTomorrow()
  await bell(1).click()
  await page
    .getByRole('dialog', { name: 'Inbox', exact: true })
    .getByRole('button', { name: 'Daily briefing', exact: true })
    .click()

  const merge = part('Yesterday').getByRole('list', { name: 'Website' }).getByRole('button')
  await expect(merge).toContainText('Pull request #42 merged')
  await expect(part('Yesterday').getByRole('button')).toHaveCount(1)
  await expect(part('Today').getByRole('button')).toHaveCount(2)
  await expect(part('Today').getByRole('list', { name: 'E2E project 1' })).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/daily-briefing.png') })

  const failed = part('Today').getByRole('list', { name: 'Mobile app' }).getByRole('button')
  await expect(failed).toContainText('test failed')
  await failed.click()
  await expect(page.getByRole('tab', { name: 'Fix login', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(bell(1)).toBeVisible()
})

test('the briefing tab can be pinned, split, moved to a window and restored after a restart', async () => {
  test.setTimeout(60_000)
  await widenWindow()
  await createAndOpenProject()
  await openBriefingMenu()
  await briefingTab().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Pin Tab', exact: true }).click()
  await expect(briefingTab().locator('..').locator('[aria-label="Pinned tab"]')).toBeVisible()
  await page.keyboard.press('Control+Backslash')
  await expect(briefingTab()).toHaveCount(2)

  const opened = app!.waitForEvent('window')
  await briefingTab().last().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const floating = await opened
  await expect(part('Today', floating)).toContainText('Nothing planned for today')
  await expect(briefingTab()).toHaveCount(1)

  await closeApp()
  await launchApp()
  await expect(briefingTab()).toHaveCount(1)
  await expect(briefingTab().locator('..').locator('[aria-label="Pinned tab"]')).toBeVisible()
  await briefingTab().click()
  await expect(part('Today')).toContainText('Nothing planned for today')
})
