import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { diagnosticReportSchema } from '../src/shared/diagnostics'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { createWorkItem } from './support/steps'

const diagnosticArtifacts = join(process.cwd(), 'output', 'playwright', 'diagnostic-demo')

async function recordDiagnosticTrace(name: string, action: () => Promise<void>): Promise<void> {
  const context = app!.context()
  await mkdir(diagnosticArtifacts, { recursive: true })
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true })
  try {
    await test.step(name, action)
  } finally {
    await context.tracing.stop({ path: join(diagnosticArtifacts, `${name}.zip`) })
  }
}

test('diagnostic reports capture renderer errors, export redacted JSON, and offer next-launch review', async () => {
  await rm(join(diagnosticArtifacts, 'result.txt'), { force: true })
  await recordDiagnosticTrace('before-restart', async () => {
    await createWorkItem('Diagnostic evidence')
    await expect(
      page.getByRole('button', { name: 'Export Work Item debug report', exact: true })
    ).toBeVisible()
    const destination = join(userData, 'manual-report.json')
    await app!.evaluate(({ dialog }, filePath) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, destination)
    await page.getByRole('button', { name: 'Export Work Item debug report', exact: true }).click()
    await expect
      .poll(async () => {
        try {
          return JSON.parse(await readFile(destination, 'utf8')).trigger
        } catch {
          return null
        }
      })
      .toBe('manual')
    expect(await readFile(destination, 'utf8')).toContain('Diagnostic evidence')
    await writeFile(join(diagnosticArtifacts, 'manual-report.json'), await readFile(destination))
    await page.evaluate(() => {
      const error = new Error(
        'Unexpected bug password="secret-for-test" alice@example.com C:\\Users\\Alice\\repo'
      )
      window.dispatchEvent(new ErrorEvent('error', { error }))
      window.dispatchEvent(new ErrorEvent('error', { error }))
    })
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.api.diagnostics.request({ action: 'state' })))
            .reports[0]?.occurrences
      )
      .toBe(2)
  })
  await closeApp()
  await launchApp()
  await recordDiagnosticTrace('after-restart', async () => {
    await page.getByRole('button', { name: 'Open Diagnostics', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await expect(settings.getByRole('tab', { name: 'Diagnostics', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    await expect(settings.getByRole('region', { name: 'Diagnostics', exact: true })).toContainText(
      '2 occurrences'
    )
    await page.screenshot({ path: join(diagnosticArtifacts, 'diagnostics.png') })
    const automatic = join(userData, 'automatic-report.json')
    await app!.evaluate(({ dialog }, filePath) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, automatic)
    await settings.getByRole('button', { name: 'Save diagnostic report', exact: true }).click()
    await expect
      .poll(async () => {
        try {
          return JSON.parse(await readFile(automatic, 'utf8')).trigger
        } catch {
          return null
        }
      })
      .toBe('app-error')
    const exported = await readFile(automatic, 'utf8')
    expect(exported).toContain('Diagnostic evidence')
    for (const secret of ['secret-for-test', 'alice@example.com', 'Alice'])
      expect(exported).not.toContain(secret)
    await writeFile(join(diagnosticArtifacts, 'automatic-report.json'), exported)
    await settings.getByRole('button', { name: 'Delete diagnostic report', exact: true }).click()
    await expect(settings.getByText('No diagnostic reports saved.', { exact: true })).toBeVisible()
  })
  await writeFile(
    join(diagnosticArtifacts, 'result.txt'),
    [
      'PASS: manual Work Item JSON export contains the selected evidence.',
      'PASS: two renderer errors are grouped as two occurrences.',
      'PASS: next-launch notice opens Settings -> Diagnostics.',
      'PASS: automatic JSON export contains evidence and redacts the fake password, email, and username.',
      'PASS: deleting the report removes it from Diagnostics.',
      'Artifacts: manual-report.json, automatic-report.json, diagnostics.png, before-restart.zip, after-restart.zip.',
      'Trace files contain synthetic test inputs; all app data was created in an isolated temporary directory.'
    ].join('\n') + '\n'
  )
  console.log(`Diagnostic demo output: ${diagnosticArtifacts}`)
})

test('diagnostic reports survive renderer crashes and unexpected application exit', async () => {
  await rm(join(diagnosticArtifacts, 'crash-result.txt'), { force: true })
  await recordDiagnosticTrace('renderer-crash', async () => {
    await createWorkItem('Crash evidence')
  })
  const rendererPid = await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()
  )
  expect(rendererPid).toBeGreaterThan(0)
  expect(rendererPid).not.toBe(app!.process().pid)
  // The report covers the Work Item that the renderer last said it was showing.
  await expect
    .poll(() => readFile(join(userData, 'diagnostics', 'session.json'), 'utf8').catch(() => ''))
    .toMatch(/"lastWorkItemId":\s*"/)
  // Abruptly terminate the renderer without waiting for a native crash dump.
  process.kill(rendererPid, 'SIGKILL')
  const indexPath = join(userData, 'diagnostics', 'reports-index.json')
  const reportFilePath = (id: string): string =>
    join(userData, 'diagnostics', 'reports', `${id}.json`)
  await expect
    .poll(
      async () => {
        const text = await readFile(indexPath, 'utf8').catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
          return null
        })
        return text
          ? JSON.parse(text).reports.map((report: { trigger: string }) => report.trigger)
          : []
      },
      { message: 'Cubit persists a report after the renderer process is killed' }
    )
    .toContain('renderer-crash')
  const crashId = JSON.parse(await readFile(indexPath, 'utf8')).reports[0].id as string
  const crashReport = diagnosticReportSchema.parse(
    JSON.parse(await readFile(reportFilePath(crashId), 'utf8'))
  )
  expect(JSON.stringify(crashReport.evidence)).toContain('Crash evidence')
  await writeFile(
    join(diagnosticArtifacts, 'renderer-crash-report.json'),
    JSON.stringify(crashReport, null, 2)
  )
  await closeApp()
  await launchApp()
  const afterCrash = await page.evaluate(() => window.api.diagnostics.request({ action: 'state' }))
  expect(afterCrash.reports).toHaveLength(1)
  expect(afterCrash.reports[0].trigger).toBe('renderer-crash')
  expect(await readFile(reportFilePath(afterCrash.reports[0].id), 'utf8')).toContain(
    'Crash evidence'
  )
  await page.getByRole('main').getByText('Crash evidence', { exact: true }).click()
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(join(userData, 'diagnostics', 'session.json'), 'utf8'))
          .lastWorkItemId
    )
    .toBe(crashReport.workItemIds[0])
  const exited = once(app!.process(), 'exit')
  await app!.evaluate(({ app }) => app.exit(1)).catch(() => undefined)
  await exited
  await closeApp()
  await launchApp()
  await recordDiagnosticTrace('unexpected-shutdown-recovery', async () => {
    const afterExit = await page.evaluate(() => window.api.diagnostics.request({ action: 'state' }))
    expect(afterExit.reports).toHaveLength(2)
    expect(afterExit.reports[0].trigger).toBe('unexpected-shutdown')
    const shutdownReportText = await readFile(reportFilePath(afterExit.reports[0].id), 'utf8')
    expect(shutdownReportText).toContain('Crash evidence')
    const shutdownReport = diagnosticReportSchema.parse(JSON.parse(shutdownReportText))
    expect(JSON.stringify(shutdownReport.evidence)).toContain('Crash evidence')
    await writeFile(
      join(diagnosticArtifacts, 'unexpected-shutdown-report.json'),
      JSON.stringify(shutdownReport, null, 2)
    )
    await page.getByRole('button', { name: 'Open Diagnostics', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Diagnostics', exact: true })).toContainText(
      'unexpected shutdown'
    )
    await page.screenshot({ path: join(diagnosticArtifacts, 'crash-recovery.png') })
  })
  await writeFile(
    join(diagnosticArtifacts, 'crash-result.txt'),
    'PASS: abrupt renderer termination produced a report with Work Item evidence.\nPASS: forced app exit produced an unexpected-shutdown report on restart.\nTraces: renderer-crash.zip and unexpected-shutdown-recovery.zip.\n'
  )
  console.log(`Crash recovery demo output: ${diagnosticArtifacts}`)
})
