import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { AppStateDocument } from '../src/main/persistence/schemas'
import { openTab, restoreWorkbench } from '../src/renderer/src/models/workbenchTabs'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { restoreSession } from './support/restoreProjectConversation'
import { createWorkItem } from './support/steps'

async function workingSetKiB(): Promise<number> {
  return app!.evaluate(({ app }) =>
    app.getAppMetrics().reduce((sum, process) => sum + process.memory.workingSetSize, 0)
  )
}

test('@stress restores a large project and releases its tabs', async () => {
  test.skip(!process.env.CUBIT_STRESS, 'Nightly workload')
  test.setTimeout(120000)
  await createWorkItem('Seed')
  await closeApp()
  const file = join(userData, 'persistence', 'app-state.json')
  const state: AppStateDocument = JSON.parse(await readFile(file, 'utf8'))
  const seed = state.workItems[0]
  state.workItems = Array.from({ length: 700 }, (_, index) => ({
    ...seed,
    id: randomUUID(),
    name: 'Load item ' + index
  }))
  await writeFile(file, JSON.stringify(state))
  const start = performance.now()
  await launchApp()
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const reply = await window.api.projects.request({ action: 'state' })
        return reply.ok ? reply.workItems.length : 0
      })
    )
    .toBe(700)
  const projectLoadMs = Math.round(performance.now() - start)
  const idleKiB = await workingSetKiB()
  let session = restoreWorkbench(null)
  for (const item of state.workItems.slice(0, 24))
    session = openTab(session, { kind: 'workItem', entityId: item.id }, randomUUID(), {
      permanent: true
    })
  const restoreStart = performance.now()
  await restoreSession(page, session)
  const tabs = page
    .getByRole('tablist', { name: 'Workspace tabs' })
    .getByRole('tab', { name: /Load item/ })
  await expect(tabs).toHaveCount(24, { timeout: 30000 })
  const field = page
    .getByRole('region', { name: 'Work item details', exact: true })
    .getByRole('textbox', { name: 'Name', exact: true })
  await expect(field).toHaveValue('Load item 23')
  const restoreMs = Math.round(performance.now() - restoreStart)
  for (const index of [0, 5, 10, 15, 20, 23]) {
    await tabs.nth(index).click()
    await expect(field).toHaveValue('Load item ' + index)
  }
  const openKiB = await workingSetKiB()
  await tabs.last().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close All', exact: true }).click()
  await expect(tabs).toHaveCount(0)
  const closedKiB = await workingSetKiB()
  await writeFile(
    'output/stress.json',
    JSON.stringify({ projectLoadMs, restoreMs, idleKiB, openKiB, closedKiB })
  )
})
