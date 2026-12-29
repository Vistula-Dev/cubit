import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { expect } from '@playwright/test'
import type { PerformanceSnapshot } from '../src/shared/performance'
import { page, test } from './support/app'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { createProject, openIdeas } from './support/steps'

interface E2EBudgetEntry {
  maxMs: number
  targetMs: number
  targetIssue: string
}

interface PerfBudgets {
  runtime: {
    e2eBudgets: {
      coldStartupMs: E2EBudgetEntry
      tabSwitchMs: E2EBudgetEntry
      typingP95Ms: E2EBudgetEntry
      streamingFirstTokenMs: E2EBudgetEntry
      streamingCompleteMs: E2EBudgetEntry
    }
  }
}

async function loadBudgets(): Promise<PerfBudgets['runtime']['e2eBudgets']> {
  const raw = await readFile(join(process.cwd(), 'perf-budgets.json'), 'utf8')
  const parsed = JSON.parse(raw) as PerfBudgets
  const multiplier = process.env.CI ? 1.5 : 1
  const scale = (entry: E2EBudgetEntry): E2EBudgetEntry => ({
    ...entry,
    maxMs: Math.round(entry.maxMs * multiplier)
  })
  return {
    coldStartupMs: scale(parsed.runtime.e2eBudgets.coldStartupMs),
    tabSwitchMs: scale(parsed.runtime.e2eBudgets.tabSwitchMs),
    typingP95Ms: scale(parsed.runtime.e2eBudgets.typingP95Ms),
    streamingFirstTokenMs: scale(parsed.runtime.e2eBudgets.streamingFirstTokenMs),
    streamingCompleteMs: scale(parsed.runtime.e2eBudgets.streamingCompleteMs)
  }
}

async function flushAndSnapshot(): Promise<PerformanceSnapshot> {
  return page.evaluate(async () => {
    window.dispatchEvent(new Event('cubit:perf-flush'))
    await new Promise((resolve) => setTimeout(resolve, 60))
    const reply = await window.api.performance.request({ action: 'snapshot' })
    if (!reply.ok) throw new Error(reply.error)
    return reply.snapshot
  })
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)
  return Math.round(sorted[index] * 100) / 100
}

test('runtime performance telemetry and core user interactions stay within budgets', async () => {
  const budgets = await loadBudgets()

  // 1. Cold startup milestones (wait for Electron's first paint / ready-to-show under xvfb)
  await expect
    .poll(
      async () => {
        const snapshot = await flushAndSnapshot()
        return (
          snapshot.startupMilestones.windowReadyToShow !== undefined &&
          snapshot.startupMilestones.rendererMounted !== undefined
        )
      },
      { timeout: budgets.coldStartupMs.maxMs }
    )
    .toBe(true)
  const startupSnapshot = await flushAndSnapshot()
  expect(startupSnapshot.startupMilestones.appReady).toBeDefined()
  expect(startupSnapshot.startupMilestones.windowCreated).toBeDefined()
  expect(startupSnapshot.startupMilestones.windowReadyToShow).toBeDefined()
  expect(JSON.stringify(startupSnapshot)).toContain('commit.CubitApp')
  const startupMs = startupSnapshot.startupMilestones.windowReadyToShow
  expect(startupMs).toBeLessThanOrEqual(budgets.coldStartupMs.maxMs)

  // Prepare a Project, Conversation tab, and Ideas tab
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  const restoreStart = performance.now()
  await restoreProjectConversation(page)
  const conversationRestoreMs = Math.round(performance.now() - restoreStart)
  const ideasStart = performance.now()
  await openIdeas()
  await expect(page.getByRole('textbox', { name: 'Idea title', exact: true })).toBeVisible()
  const ideasFirstOpenMs = Math.round(performance.now() - ideasStart)
  const fontResults = await page.evaluate(async () => {
    const families = ['Atkinson Hyperlegible', 'Inter', 'JetBrains Mono', 'Joan']
    const loaded = await Promise.all(
      families.map(async (family) => (await document.fonts.load(`16px "${family}"`)).length > 0)
    )
    const faces = await Promise.allSettled([...document.fonts].map((face) => face.load()))
    const blocked = faces.filter(({ status }) => status === 'rejected').length
    const remoteFonts = window.performance
      .getEntriesByType('resource')
      .some(({ name }) => /fonts\.(googleapis|gstatic)\.com/.test(name))
    return { loaded, blocked, remoteFonts }
  })
  expect(fontResults.loaded).toEqual([true, true, true, true])
  expect(fontResults.blocked).toBe(0)
  expect(fontResults.remoteFonts).toBe(false)

  // 2. Tab switching latency (warm up once after reload so steady-state switching is measured)
  const conversationTab = page.getByRole('tab', { name: /^New conversation/i })
  const ideasTab = page.getByRole('tab', { name: 'Ideas', exact: true })
  await conversationTab.click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await ideasTab.click()
  await expect(page.getByRole('textbox', { name: 'Idea title', exact: true })).toBeVisible()

  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Retained draft')
  const switchTimes: number[] = []
  for (let iteration = 0; iteration < 4; iteration++) {
    const startToConversation = performance.now()
    await conversationTab.click()
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
    switchTimes.push(performance.now() - startToConversation)

    const startToIdeas = performance.now()
    await ideasTab.click()
    await expect(page.getByRole('textbox', { name: 'Idea title', exact: true })).toBeVisible()
    switchTimes.push(performance.now() - startToIdeas)
  }
  await expect(page.getByRole('textbox', { name: 'Idea title', exact: true })).toHaveValue(
    'Retained draft'
  )
  await conversationTab.click()
  const tabSwitchP95Ms = percentile(switchTimes, 0.95)
  expect(tabSwitchP95Ms).toBeLessThanOrEqual(budgets.tabSwitchMs.maxMs)

  // Reset tracker before measuring typing & streaming
  await page.evaluate(async () => {
    await window.api.performance.request({ action: 'reset' })
  })

  // 3. Composer typing latency
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.click()
  const sampleText = 'Benchmarking Cubit typing responsiveness.'
  const keystrokeTimes: number[] = []
  for (const ch of sampleText) {
    const start = performance.now()
    await page.keyboard.type(ch)
    keystrokeTimes.push(performance.now() - start)
  }
  await expect(composer).toContainText(sampleText)
  const typingP95Ms = percentile(keystrokeTimes, 0.95)
  expect(typingP95Ms).toBeLessThanOrEqual(budgets.typingP95Ms.maxMs)

  // 4. Streaming throughput
  await composer.press('ControlOrMeta+a')
  await composer.press('Backspace')
  await composer.fill('STREAM_PROBE')
  const streamStart = performance.now()
  await composer.press('Enter')
  await expect(page.locator('.assistant-markdown strong').getByText('First')).toBeVisible({
    timeout: budgets.streamingFirstTokenMs.maxMs
  })
  const streamingFirstTokenMs = Math.round((performance.now() - streamStart) * 100) / 100
  await expect(page.locator('.streaming-token-fade')).toHaveCount(0, {
    timeout: budgets.streamingCompleteMs.maxMs
  })
  const streamingCompleteMs = Math.round((performance.now() - streamStart) * 100) / 100

  expect(streamingFirstTokenMs).toBeLessThanOrEqual(budgets.streamingFirstTokenMs.maxMs)
  expect(streamingCompleteMs).toBeLessThanOrEqual(budgets.streamingCompleteMs.maxMs)

  // 5. Collect and persist structured runtime telemetry summary
  const finalSnapshot = await flushAndSnapshot()
  expect(finalSnapshot.startupMilestones.rendererMounted).toBeGreaterThan(0)
  expect(finalSnapshot.main.counters['persistence.write'] ?? 0).toBeGreaterThan(0)
  expect(
    finalSnapshot.main.counters['ipc.request.conversations:request.send'] ?? 0
  ).toBeGreaterThan(0)

  const report = {
    measuredAt: new Date().toISOString(),
    metrics: {
      coldStartupMs: startupMs,
      conversationRestoreMs,
      ideasFirstOpenMs,
      tabSwitchP95Ms,
      typingP95Ms,
      streamingFirstTokenMs,
      streamingCompleteMs
    },
    budgets,
    counters: {
      main: finalSnapshot.main.counters,
      renderer: finalSnapshot.renderer.counters
    },
    rendererLongTasks: {
      count: finalSnapshot.renderer.longTaskCount,
      maxMs: finalSnapshot.renderer.maxLongTaskMs
    },
    memoryMB: finalSnapshot.main.memoryMB
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    await writeFile(
      process.env.GITHUB_STEP_SUMMARY,
      [
        '## Runtime performance',
        '',
        ...Object.entries(report.metrics).map(([name, value]) => '- ' + name + ' ' + value + ' ms'),
        ''
      ].join('\n'),
      { flag: 'a' }
    )
  }
  const outputDir = join(process.cwd(), 'output', 'playwright')
  await mkdir(outputDir, { recursive: true })
  await writeFile(
    join(outputDir, 'performance-metrics.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  )
})

test('Work Item edits do not reload Conversations and search stays idle while closed', async () => {
  await createProject()
  await expect
    .poll(
      async () =>
        (await flushAndSnapshot()).main.counters['ipc.request.conversations:request.list'] ?? 0
    )
    .toBeGreaterThan(0)
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await expect(page.getByRole('button', { name: 'New Work Item' })).toBeVisible()
  await page.evaluate(() => window.api.performance.request({ action: 'reset' }))
  await page.getByRole('button', { name: 'New Work Item' }).click()
  const dialog = page.getByRole('dialog', { name: 'New Work Item' })
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Performance item')
  await dialog.getByRole('button', { name: 'Create Work Item' }).click()
  await page.getByRole('main').getByText('Performance item', { exact: true }).click()
  const details = page.getByRole('region', { name: 'Work item details', exact: true })
  await details.getByRole('textbox', { name: 'Name', exact: true }).fill('Updated performance item')
  await details.getByRole('textbox', { name: 'Description', exact: true }).focus()
  await expect
    .poll(async () => {
      const reply = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return reply.ok && reply.workItems.some((item) => item.name === 'Updated performance item')
    })
    .toBe(true)
  const snapshot = await flushAndSnapshot()
  expect(snapshot.main.counters['ipc.request.conversations:request.list'] ?? 0).toBe(0)
  expect(snapshot.main.counters['ipc.request.conversations:request.search'] ?? 0).toBe(0)
})

test('Project editor sections mount on first expansion and remain mounted', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const section = page.getByRole('region', { name: 'Agent instructions', exact: true })
  const field = section.locator('textarea[aria-label="Commit message instructions"]')
  await expect(field).toHaveCount(0)
  await section.locator('summary').click()
  await expect(field).toBeVisible()
  await field.fill('Keep this draft')
  await section.locator('summary').click()
  await expect(field).toHaveCount(1)
  await section.locator('summary').click()
  await expect(field).toHaveValue('Keep this draft')
})

test('inactive Project tabs catch up and retain the other tab draft', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  const projectTab = page.getByRole('tab', { name: 'E2E project', exact: true })
  await openIdeas()
  const title = page.getByRole('textbox', { name: 'Idea title', exact: true })
  await title.fill('Draft survives switching')
  const created = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return window.api.projects.request({
      action: 'createWorkItem',
      projectId: state.projects[0].id,
      name: 'Arrived while inactive',
      description: '',
      assistanceMode: false,
      lifecycleState: 'draft'
    })
  })
  expect(created.ok).toBe(true)
  await projectTab.click()
  await expect(
    page.getByRole('main').getByText('Arrived while inactive', { exact: true })
  ).toBeVisible()
  await page.getByRole('tab', { name: 'Ideas', exact: true }).click()
  await expect(title).toHaveValue('Draft survives switching')
})
