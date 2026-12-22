import { installGitHubIssuesJourney } from './githubIssuesJourney'
import { implementationPlanSections } from '../src/shared/implementationPlan'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { PERSISTENCE_SCHEMA_VERSION } from '../src/main/persistence/schemas'
import type { Project, WorkItemData } from '../src/shared/projects'
import type { ProviderConfig } from '../src/shared/providers'
import { createWorkItemTimelineEntry } from '../src/shared/workItemTimeline'
import { expectTerminalRetained, rememberTerminal } from './terminalRetention'
import { restoreProjectConversation } from './restoreProjectConversation'
import { installClickUpJourney, changeClickUpJourney } from './clickupJourney'
import type {
  GitHubRequest,
  GitHubPullRequest,
  GitHubBranchPublicationStatus
} from '../src/shared/integrations/github/contracts'
import type { ConversationModelTarget } from '../src/shared/conversations'
import type { TerminalRequest } from '../src/shared/terminal'
import type { ClickUpReply, ClickUpRequest } from '../src/shared/integrations/clickup/contracts'
import type { TaskSourceBinding } from '../src/shared/taskSources'
import { diagnosticReportSchema } from '../src/shared/diagnostics'

let app: ElectronApplication | undefined
let page: Page
let userData: string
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

const fakeCodex = String.raw`#!/usr/bin/env node
const readline = require('node:readline')
const lines = readline.createInterface({ input: process.stdin })
const send = (value) => process.stdout.write(JSON.stringify(value) + '\n')
const marker = String.fromCharCode(0xe200) + 'cite' + String.fromCharCode(0xe202) + 'turn0search0' + String.fromCharCode(0xe202) + 'turn0search1' + String.fromCharCode(0xe201)
const unknownMarker = String.fromCharCode(0xe200) + 'cite' + String.fromCharCode(0xe202) + 'turn0search2' + String.fromCharCode(0xe201)
const citationResponse = 'Search evidence ' + marker + ' and ' + unknownMarker + '.\n\n' + String.fromCharCode(96) + marker + String.fromCharCode(96)
const searchResults = () => {
  let origin = 'https://example.com'
  try { origin = require('node:fs').readFileSync(require('node:path').join(process.env.USERPROFILE, 'citation-icon-origin'), 'utf8') } catch {}
  return [
    { ref_id: 'turn0search0', title: 'First source with a very long title that should be truncated in the citation pill', url: origin + '/first' },
    { ref_id: 'turn0search1', title: 'Second source', url: 'http://127.0.0.1:1/second' },
    { ref_id: 'turn0search2', title: 'Unsafe source', url: 'javascript:alert(1)' }
  ]
}
let reviewSkillPath
let runDirectory
let reviewConversation = false
let turn = 0
const pendingTurns = new Map()
if (process.argv.some((argument) => argument.startsWith('model_providers.'))) process.exit(2)
lines.on('line', (line) => {
  const request = JSON.parse(line)
  const reply = (result) => send({ id: request.id, result })
  if (request.method === 'initialize') return reply({ userAgent: 'fake-codex/1.0' })
  if (request.method === 'thread/read') return reply({ thread: { turns: [{ items: [
    { type: 'webSearch', id: 'web-search', results: searchResults() },
    { type: 'agentMessage', id: 'citation-answer', text: citationResponse }
  ] }] } })
  if (request.method === 'account/read')
    return reply({ account: { type: 'test' }, requiresOpenaiAuth: true })
  if (request.method === 'model/list')
    return reply({ data: [{ model: 'fake-model', displayName: 'Fake Model', inputModalities: ['text', 'image'], supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }], defaultReasoningEffort: 'low' }, { model: 'text-model', displayName: 'Text Only', inputModalities: ['text'], supportedReasoningEfforts: [] }], nextCursor: null })
  if (request.method === 'account/rateLimits/read') return reply({ rateLimits: {
    primary: { usedPercent: 14, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 7200 },
    secondary: { usedPercent: 2, windowDurationMins: 10080, resetsAt: Math.floor(Date.now() / 1000) + 604800 }
  } })
  if (request.method === 'plugin/read') return send({id:request.id,error:{code:-32601,message:'Not installed'}});
  if (request.method === 'experimentalFeature/list') return reply({data:[],nextCursor:null});
  if (request.method === 'skills/list') {
    reviewSkillPath = require('node:path').join(process.env.USERPROFILE, 'skills', 'review', 'SKILL.md')
    return reply({ data: [{ cwd: request.params.cwds[0], skills: [
      { name: 'review', description: 'Review this change', path: reviewSkillPath, scope: 'repo', enabled: true },
      { name: 'ask-matt', description: 'Ask Matt about this code', path: require('node:path').join(process.env.USERPROFILE, 'skills', 'ask-matt', 'SKILL.md'), scope: 'repo', enabled: true },
      { name: 'docs', description: 'Write documentation', path: require('node:path').join(process.env.USERPROFILE, 'skills', 'docs', 'SKILL.md'), scope: 'repo', enabled: true }
      ,{ name: 'suite:template-with-a-long-skill-name', description: 'Requires a missing runtime capability', path: require('node:path').join(process.env.USERPROFILE, 'skills', 'blocked', 'SKILL.md'), scope: 'user', enabled: true }
    ], errors: [] }] })
  }
  if (request.method === 'thread/start' || request.method === 'thread/resume') {
    runDirectory = request.params.cwd
    reviewConversation = request.params.developerInstructions?.includes('Review the correctness') || false
    return reply({ thread: { id: request.params.threadId || 'fake-thread' } })
  }
  if (request.method === 'turn/interrupt') {
    for (const timer of pendingTurns.get(request.params.turnId) || []) clearTimeout(timer)
    pendingTurns.delete(request.params.turnId)
    reply({})
    return send({ method: 'turn/completed', params: { threadId: request.params.threadId, turn: { id: request.params.turnId, status: 'interrupted' } } })
  }
  if (request.method === 'turn/start') {
    const id = 'fake-turn-' + ++turn
    const menuWait = request.params.input.some(item => item.type === 'text' && item.text.includes('MENU_WAIT'))
    const reviewStatus = request.params.input.some(item => item.type === 'text' && item.text.includes('No implementation changes remain')) ? 'none' : 'required'
    const planResponse = request.params.input.find((item) => item.type === 'text' && item.text.startsWith('PLAN_RESPONSE:'))?.text.slice('PLAN_RESPONSE:'.length)
    const specificationPrompt = request.params.input.find(item => item.type === 'text' && item.text.startsWith('Draft an Idea specification'))?.text
    let specificationResponse
    let specificationDelay = 0
    if (specificationPrompt) {
      const context = JSON.parse(specificationPrompt.split('\nContext:\n')[1])
      specificationDelay = context.title === 'Discussed color' ? 2500 : 0
      const latest = context.messages.filter(message => message.role === 'user').at(-1)
      specificationResponse = JSON.stringify({
        problem: context.objective, intendedBehavior: latest.text,
        requirements: [{existingId: context.currentSpecification?.requirements[0]?.id ?? null,
          text: latest.text, acceptanceCriteria: ['Verify: ' + latest.text], sources: [latest.source]}],
        constraints: context.questions.filter(question => !question.answer).map(question => question.text).join('\n'),
        nonGoals: '', sources: [latest.source]
      })
      if (latest.text === 'FAIL_SPECIFICATION') specificationResponse = JSON.stringify({ problem: 42 })
    }
    const extractionPrompt = request.params.input.find(item => item.type === 'text' && item.text.startsWith('Extract Idea discoveries'))?.text
    const breakdownPrompt = request.params.input.find(item => item.type === 'text' && item.text.startsWith('Draft an end-to-end Idea task breakdown'))?.text
    let breakdownResponse
    if (breakdownPrompt) {
      const context = JSON.parse(breakdownPrompt.split('\nContext:\n')[1])
      breakdownResponse = JSON.stringify({tickets:[{
        id:context.currentBreakdown?.tickets[0]?.id ?? require('node:crypto').randomUUID(),
        title:'Deliver action indicators', objective:context.currentSpecification.intendedBehavior,
        exclusions:'No automatic execution', acceptanceCriteria:['Indicators use the reviewed color'],
        requirementIds:context.currentSpecification.requirements.map(requirement=>requirement.id),
        decisionIds:context.currentSpecification.decisionIds, blockers:[]
      }],deferrals:[]})
    }
    let extractionResponse
    const projectPrompt = request.params.input.find(item => item.type === 'text' && item.text.startsWith('Suggest Project creation defaults'))?.text
    let projectResponse
    if (projectPrompt) {
      const context = JSON.parse(projectPrompt.split('\nContext:\n')[1])
      projectResponse = context.messages.filter(message => message.role === 'user').at(-1)?.text === 'FAIL_PROJECT'
        ? 'invalid JSON'
        : JSON.stringify({name:'Action Tracker',description:'A TypeScript desktop application for tracking actions.'})
    }
    if (extractionPrompt) {
      const context = JSON.parse(extractionPrompt.split('\nContext:\n')[1])
      const latest = context.messages.filter(message => message.role === 'user').at(-1)
      extractionResponse = JSON.stringify({
        title: 'Action color discovery', objective: 'Use the agreed action color',
        findings: [{text: 'Decision: ' + latest.text, sources:[latest.source]}],
        questions: (context.title === 'Question controls'
          ? [{text:'Which format?',blocking:true,sources:[latest.source]}, {text:'Which theme?',blocking:false,sources:[latest.source]}]
          : [{text:'Which format?',blocking:true,sources:[latest.source]}])
          .filter(candidate => !context.questions.some(question => question.text === candidate.text)),
        answers: latest.text.includes('JSON') ? context.questions.filter(question => !question.answer).map(question => ({questionId:question.id,answer:'JSON',sources:[latest.source]})) : []
      })
    }
    const implementation = request.params.input.some((item) => item.type === 'text' && item.text.startsWith('Implement the approved Implementation Plan'))
    if (implementation) {
      require('node:fs').writeFileSync(require('node:path').join(runDirectory, 'implemented-' + turn + '.txt'), 'done')
    }
    if (request.params.input.some((item) => item.type === 'text' && item.text.startsWith('$review')) &&
        JSON.stringify(request.params.input) !== JSON.stringify([
          { type: 'skill', name: 'review', path: reviewSkillPath },
          ...(request.params.input.some((item) => item.type === 'text' && item.text.includes('$docs'))
            ? [{ type: 'skill', name: 'docs', path: require('node:path').join(process.env.USERPROFILE, 'skills', 'docs', 'SKILL.md') }] : []),
          { type: 'text', text: '$review@' + require('node:crypto').createHash('sha256').update(JSON.stringify(['repo', reviewSkillPath])).digest('hex') + ' inspect this' + (request.params.input.some(item => item.type === 'text' && item.text.includes('$docs')) ? ' $docs@' + require('node:crypto').createHash('sha256').update(JSON.stringify(['repo', require('node:path').join(process.env.USERPROFILE, 'skills', 'docs', 'SKILL.md')])).digest('hex') : '') }
        ])) return send({ id: request.id, error: { code: -1, message: 'wrong skill input' } })
    reply({ turn: { id, status: 'inProgress' } })
    const timers = []
    const citationTurn = request.params.input.some(item => item.type === 'text' && item.text === 'WEB_CITATIONS')
    if (citationTurn) timers.push(setTimeout(() => send({ method: 'item/completed', params: { threadId: request.params.threadId, turnId: id, item: { type: 'webSearch', id: 'web-search', results: searchResults() } } }), 100))
    if (implementation) timers.push(setTimeout(() => send({ method: 'item/completed', params: { threadId: request.params.threadId, turnId: id, item: { type: 'commandExecution', id: 'check-' + turn, command: 'pnpm test', cwd: '.', status: 'completed', commandActions: [], aggregatedOutput: 'pass', exitCode: 0, durationMs: 1 } } }), 300))
    timers.push(setTimeout(() => send({ method: 'item/agentMessage/delta', params: { threadId: request.params.threadId, turnId: id, itemId: 'fake-item-' + turn, delta: (citationTurn && citationResponse) || projectResponse || breakdownResponse || extractionResponse || specificationResponse || planResponse || (request.params.input.some(item => item.type === 'text' && item.text.startsWith('Generate a Git commit message')) ? 'Implement the scoped change' : reviewConversation ? 'Retained response\n\n<!-- cubit-review-changes: ' + reviewStatus + ' -->' : 'Retained response') } }), implementation ? 1000 : specificationDelay || 500))
    timers.push(setTimeout(() => {
      pendingTurns.delete(id)
      send({ method: 'turn/completed', params: { threadId: request.params.threadId, turn: { id, status: 'completed' } } })
    }, menuWait ? 60_000 : implementation ? 2000 : specificationDelay ? specificationDelay + 200 : 700))
    pendingTurns.set(id, timers)
  }
})
`

async function configureFakeCodex(): Promise<void> {
  for (const name of ['review', 'docs', 'ask-matt', 'blocked']) {
    const packagePath = join(userData, 'skills', name)
    await mkdir(packagePath, { recursive: true })
    await writeFile(join(packagePath, 'SKILL.md'), `# ${name}\nPropose reviewed content.`)
    await writeFile(
      join(packagePath, 'cubit-skill.json'),
      JSON.stringify({
        slots: name === 'ask-matt' ? [] : ['planning', 'specification', 'implementation', 'review'],
        ...(name === 'blocked' ? { tools: ['delegation'] } : {})
      })
    )
  }
  const script = join(userData, 'app-server')
  await writeFile(script, fakeCodex)
  await chmod(script, 0o700)
  const executable = process.platform === 'win32' ? process.execPath : script
  const config = (enabled: boolean, selectedExecutable = ''): ProviderConfig => ({
    enabled,
    executable: selectedExecutable,
    home: '',
    port: 11434,
    model: enabled ? 'fake-model' : '',
    effort: ''
  })
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({
      providers: {
        codex: config(true, executable),
        ollama: config(false),
        lmstudio: { ...config(false), port: 1234 }
      }
    })
  )
}

function launchEnvironment(): Record<string, string> {
  const environment: Record<string, string | undefined> = {
    ...process.env,
    APPDATA: userData,
    LOCALAPPDATA: userData,
    XDG_CONFIG_HOME: userData,
    USERPROFILE: userData
  }
  delete environment.ELECTRON_RUN_AS_NODE
  return Object.fromEntries(
    Object.entries(environment).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
}

async function launchApp(): Promise<void> {
  app = await electron.launch({
    args: [
      join(process.cwd(), 'out/main/index.js'),
      '--disable-gpu',
      `--user-data-dir=${userData}`
    ],
    env: launchEnvironment()
  })
  await app.firstWindow()
  // Restored floating windows can finish loading before the main window.
  await expect
    .poll(() => app!.windows().some((window) => window.url().endsWith('/index.html')))
    .toBe(true)
  page = app.windows().find((window) => window.url().endsWith('/index.html'))!
}

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), 'cubit-e2e-'))
  await configureFakeCodex()
  await launchApp()
})

test.afterEach(async () => {
  await app?.close().catch(() => undefined)
  app = undefined
  await rm(userData, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 })
})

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
  await app!.close()
  app = undefined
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
  const reportsPath = join(userData, 'diagnostics', 'reports.json')
  await expect
    .poll(
      async () => {
        const text = await readFile(reportsPath, 'utf8').catch((error: NodeJS.ErrnoException) => {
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
  const crashReport = diagnosticReportSchema.parse(
    JSON.parse(await readFile(reportsPath, 'utf8')).reports[0]
  )
  expect(JSON.stringify(crashReport.evidence)).toContain('Crash evidence')
  await writeFile(
    join(diagnosticArtifacts, 'renderer-crash-report.json'),
    JSON.stringify(crashReport, null, 2)
  )
  await app!.close()
  app = undefined
  await launchApp()
  const afterCrash = await page.evaluate(() => window.api.diagnostics.request({ action: 'state' }))
  expect(afterCrash.reports).toHaveLength(1)
  expect(afterCrash.reports[0].trigger).toBe('renderer-crash')
  expect(await readFile(reportsPath, 'utf8')).toContain('Crash evidence')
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
  app = undefined
  await launchApp()
  await recordDiagnosticTrace('unexpected-shutdown-recovery', async () => {
    const afterExit = await page.evaluate(() => window.api.diagnostics.request({ action: 'state' }))
    expect(afterExit.reports).toHaveLength(2)
    expect(afterExit.reports[0].trigger).toBe('unexpected-shutdown')
    expect(await readFile(reportsPath, 'utf8')).toContain('Crash evidence')
    const shutdownReport = diagnosticReportSchema.parse(
      JSON.parse(await readFile(reportsPath, 'utf8')).reports[0]
    )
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

test('Cubit branding is visible and the explicit data directory is preserved', async () => {
  await expect(page).toHaveTitle('Cubit')
  const logo = page.locator('img[alt="Cubit"]')
  await expect(logo).toBeVisible()
  expect(await logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toContainText('Cubit')
  expect(await app!.evaluate(({ app }) => app.getName())).toBe('Cubit')
  expect(await app!.evaluate(({ app }) => app.getPath('userData'))).toBe(userData)
})

test('spellchecking covers natural text, excludes constrained inputs and applies themed corrections', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await app!.evaluate(({ session }) => {
    if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages(['en-US'])
  })
  const menu = page.getByRole('menu', { name: 'Text editing', exact: true })
  const correction = menu.getByRole('menuitem', { name: 'spelling', exact: true })
  await openProjectCreation()
  const dialog = page.getByRole('dialog', { name: 'New Project', exact: true })
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true })
  const description = dialog.getByRole('textbox', { name: 'Description', exact: true })
  await expect(name).toHaveAttribute('spellcheck', 'true')
  await expect(description).toHaveAttribute('spellcheck', 'true')
  await expect(name).toHaveAttribute('autocorrect', 'off')
  await expect(dialog.getByRole('textbox', { name: 'Local repository folder' })).toHaveAttribute(
    'spellcheck',
    'false'
  )
  await name.fill('')
  await name.pressSequentially('speling ')
  await expect
    .poll(
      async () => {
        await name.click({ button: 'right', position: { x: 20, y: 15 } })
        return correction.isVisible()
      },
      { timeout: 20_000 }
    )
    .toBe(true)
  await expect(menu.getByRole('menuitem', { name: 'Add to dictionary', exact: true })).toBeEnabled()
  const menuColors = await menu.evaluate((element) => {
    const root = getComputedStyle(document.documentElement)
    const style = getComputedStyle(element)
    const resolve = (color: string): string => {
      const probe = document.createElement('span')
      probe.style.color = color
      document.body.append(probe)
      const resolved = getComputedStyle(probe).color
      probe.remove()
      return resolved
    }
    return {
      background: style.backgroundColor,
      foreground: style.color,
      expectedBackground: resolve(root.getPropertyValue('--color-background-secondary')),
      expectedForeground: resolve(root.getPropertyValue('--color-foreground'))
    }
  })
  expect(menuColors.background).toBe(menuColors.expectedBackground)
  expect(menuColors.foreground).toBe(menuColors.expectedForeground)
  await menu.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'spelling-context-menu.png')
  })
  await menu.press('ArrowDown')
  // Native dictionaries rank suggestions differently across platforms.
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await correction.focus()
  await page.keyboard.press('Enter')
  await expect(name).toHaveValue('spelling ')
  await name.fill('')
  await name.pressSequentially('speling ')
  await name.click({ button: 'right', position: { x: 20, y: 15 } })
  await expect(correction).toBeVisible()
  await name.fill('Changed while the menu was open')
  await correction.click()
  await expect(name).toHaveValue('Changed while the menu was open')
  const repository = dialog.getByRole('textbox', { name: 'Local repository folder' })
  await repository.fill('')
  await repository.pressSequentially('speling ')
  await repository.click({ button: 'right', position: { x: 20, y: 15 } })
  await expect(menu).toBeVisible()
  await expect(correction).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await page.keyboard.press('Escape')
  await createAndOpenProject()
  await topMenuAction('File', 'New Conversation')
  const editor = page.getByRole('textbox', { name: 'Message Codex', exact: true })
  await expect(editor).toHaveAttribute('spellcheck', 'true')
  await editor.fill('`code`')
  await editor.press('Space')
  await expect(editor.locator('code')).toHaveAttribute('spellcheck', 'false')
  await editor.press('Control+Alt+c')
  await expect(editor.locator('pre')).toHaveAttribute('spellcheck', 'false')
  const seeded = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return window.api.conversations.request({
      action: 'send',
      projectId: state.projects[0].id,
      prompt: 'Spellchecking conversation'
    })
  })
  expect(seeded.ok).toBe(true)
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page
    .getByRole('region', { name: 'Conversations', exact: true })
    .getByRole('button', { name: /^Manage / })
    .first()
    .click()
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const rename = page.getByRole('dialog', { name: 'Rename Conversation', exact: true })
  const title = rename.getByRole('textbox', { name: 'Conversation title', exact: true })
  await expect(title).toHaveAttribute('spellcheck', 'true')
  await title.fill('Spelling review')
  await rename.getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(rename).toHaveCount(0)
  await expect(
    page
      .getByRole('region', { name: 'Conversations', exact: true })
      .getByRole('button', { name: 'Manage Spelling review', exact: true })
  ).toBeAttached()

  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<input spellcheck="true" autofocus>')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  try {
    const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
    await right.getByRole('button', { name: 'Add supporting tab' }).click()
    await page.getByRole('menuitem', { name: 'Browser', exact: true }).click()
    const address = right.getByRole('textbox', { name: 'Browser address' })
    await expect(address).toHaveAttribute('spellcheck', 'false')
    await address.fill(origin)
    await right.getByRole('button', { name: 'Go', exact: true }).click()
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, url) =>
            webContents
              .getAllWebContents()
              .some(
                (contents) => contents.getType() === 'webview' && contents.getURL().startsWith(url)
              ),
          origin
        )
      )
      .toBe(true)
    const guest = await app!.evaluateHandle(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find(
            (contents) => contents.getType() === 'webview' && contents.getURL().startsWith(url)
          )!,
      origin
    )
    await guest.evaluate(async (contents) => {
      if (process.platform !== 'darwin') contents.session.setSpellCheckerLanguages(['en-US'])
      await contents.executeJavaScript('document.querySelector("input").focus()')
      await contents.insertText('speling ')
    })
    await expect(async () => {
      await guest.evaluate((contents) => {
        contents.focus()
        contents.sendInputEvent({
          type: 'mouseDown',
          button: 'right',
          x: 20,
          y: 15,
          clickCount: 1
        })
        contents.sendInputEvent({ type: 'mouseUp', button: 'right', x: 20, y: 15, clickCount: 1 })
      })
      await expect(correction).toBeVisible()
    }).toPass({ timeout: 20_000 })
    await expect(
      menu.getByRole('menuitem', { name: 'Add to dictionary', exact: true })
    ).toBeDisabled()
    await correction.click()
    expect(
      await guest.evaluate((contents) =>
        contents.executeJavaScript('document.querySelector("input").value')
      )
    ).toBe('spelling ')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('top menus expose existing actions, keyboard navigation and hidden-sidebar controls', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await expect(page.getByRole('navigation', { name: 'Application menus' })).toBeVisible()
  const labels = await page
    .getByRole('navigation', { name: 'Application menus' })
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const range = document.createRange()
        range.selectNodeContents(button)
        const bounds = range.getBoundingClientRect()
        return { left: bounds.left, right: bounds.right }
      })
    )
  for (let index = 1; index < labels.length; index++) {
    expect(labels[index].left - labels[index - 1].right).toBeGreaterThanOrEqual(15.5)
  }
  await page
    .getByRole('navigation', { name: 'Application menus' })
    .screenshot({ path: test.info().outputPath('top-menus.png') })
  const menu = (name: string): ReturnType<Page['getByRole']> =>
    page.getByRole('button', { name, exact: true })
  const item = (name: string): ReturnType<Page['getByRole']> =>
    page.getByRole('menuitem', { name, exact: true })
  await menu('File').click()
  await expect(item('New Work Item…')).toBeDisabled()
  await item('New Project…').click()
  await expect(page.getByRole('dialog', { name: 'New Project' })).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('View').click()
  await item('Left Sidebar').click()
  await expect(page.getByRole('complementary', { name: 'Main navigation' })).toBeHidden()
  await menu('File').click()
  await item('Settings…').click()
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+,')
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('Go').click()
  await item('Search…').click()
  await expect(
    page.getByRole('textbox', { name: 'Search projects, work items, and conversations' })
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('File').focus()
  await page.keyboard.press('ArrowRight')
  await expect(menu('Edit')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(item('Undo')).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('Go').click()
  await item('Ideas').click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await menu('File').click()
  await item('Close Tab').click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toHaveCount(0)
  await page.keyboard.press('Control+Shift+T')
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await menu('Run').click()
  await expect(item('Stop')).toBeDisabled()
  await page.keyboard.press('Escape')
  await menu('Terminal').click()
  await expect(item('New Terminal')).toBeDisabled()
})

test('top menus remain accessible in narrow windows', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(600, 670))
  await page.getByRole('button', { name: 'Application menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Go', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Ideas', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeAttached()
  await compactMenuAction('View', 'Left Sidebar')
  await compactMenuAction('View', 'Right Sidebar')
  const title = page.getByRole('textbox', { name: 'Idea title', exact: true })
  await title.fill('Narrow title')
  await compactMenuAction('Edit', 'Select All')
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
  await expect(title).toBeFocused()
  await page.keyboard.type('Replacement')
  await expect(title).toHaveValue('Replacement')
  await page.getByRole('button', { name: 'Application menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'File', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'New Project…', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'New Project' })).toBeVisible()
})

async function compactMenuAction(menu: string, action: string): Promise<void> {
  await page.getByRole('button', { name: 'Application menu', exact: true }).click()
  await page.getByRole('menuitem', { name: menu, exact: true }).hover()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

test('Edit Select All selects terminal output rather than the helper textarea', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject()
  await topMenuAction('Terminal', 'New Terminal')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const input = panel.locator('.xterm:visible .xterm-helper-textarea')
  await expect(input).toBeAttached()
  await expect(
    panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  ).toBeEnabled()
  await input.pressSequentially('echo MENU_BUFFER')
  await input.press('Enter')
  await expect(panel.locator('.xterm-rows')).toContainText('MENU_BUFFER')
  await topMenuAction('Edit', 'Select All')
  await expect(panel.locator('.xterm-selection > div').first()).toBeAttached()
})

test('terminal menu editing restores shell input focus after closing', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject()
  await topMenuAction('Terminal', 'New Terminal')
  const input = page
    .getByRole('region', { name: 'Terminal panel' })
    .locator('.xterm:visible .xterm-helper-textarea')
  await input.focus()
  await topMenuAction('Terminal', 'Select All')
  await expect(input).toBeFocused()
})

async function openProjectSection(title: string): Promise<void> {
  await page.getByRole('region', { name: title, exact: true }).locator('summary').click()
}

async function topMenuAction(menu: string, action: string): Promise<void> {
  await page.getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

test('top menus preserve focused text selection and rich editor history', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await topMenuAction('File', 'New Idea…')
  const title = page.getByRole('textbox', { name: 'Idea title', exact: true })
  await title.fill('Original title')
  await topMenuAction('Edit', 'Select All')
  await page.keyboard.type('Replacement title')
  await expect(title).toHaveValue('Replacement title')
  await createAndOpenProject()
  await topMenuAction('File', 'New Work Item…')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Menu work item')
  await dialog.getByRole('button', { name: 'Create Work Item', exact: true }).click()
  await expect(page.getByRole('main').getByText('Menu work item', { exact: true })).toBeVisible()
  await topMenuAction('File', 'New Conversation')
  const editor = page.getByRole('textbox', { name: 'Message Codex', exact: true })
  await editor.fill('Original message')
  await editor.press('End')
  await editor.pressSequentially(' addition')
  await topMenuAction('Edit', 'Undo')
  await expect(editor).not.toContainText('addition')
  await editor.press('Control+Shift+z')
  await expect(editor).toContainText('addition')
  await topMenuAction('View', 'Split Editor Right')
  await expect(page.getByRole('textbox', { name: 'Message Codex', exact: true })).toHaveCount(2)
  await topMenuAction('View', 'Editor Layout')
  await page.getByRole('menuitem', { name: 'Single Group', exact: true }).click()
})

test('top menus run controls follow the focused pane and terminal actions use existing sessions', async () => {
  test.setTimeout(60_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 900))
  await createAndOpenProject()
  await topMenuAction('Terminal', 'New Terminal')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await topMenuAction('Terminal', 'Clear Terminal')
  await expect(panel.locator('.xterm:visible .xterm-helper-textarea')).toBeFocused()
  await topMenuAction('Terminal', 'Split Terminal')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await topMenuAction('Terminal', 'Close Active Terminal')
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await topMenuAction('Terminal', 'Select Shell…')
  await expect(page.getByRole('menu')).toContainText(/PowerShell|Command Prompt|bash|zsh/)
  await page.keyboard.press('Escape')
  await topMenuAction('View', 'Terminal Panel')
  await topMenuAction('File', 'New Conversation')
  await page.getByRole('combobox', { name: 'Model Target' }).click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await page.getByRole('textbox', { name: 'Message Codex', exact: true }).fill('MENU_WAIT')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await topMenuAction('View', 'Split Editor Right')
  await topMenuAction('Go', 'Current Project')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Stop', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: 'Message Codex', exact: true }).click()
  await topMenuAction('Run', 'Stop')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
})

async function editIdeaSpecification(): Promise<void> {
  const edit = page.getByRole('button', { name: 'Edit specification', exact: true })
  if (await edit.count()) await edit.click()
}

async function specificationMenuAction(name: string): Promise<void> {
  await page.getByRole('button', { name: 'Specification actions', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

async function openIdeaSpecification(edit = false): Promise<void> {
  const sidebar = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await sidebar.getByRole('tab', { name: 'Idea', exact: true }).click()
  await sidebar.getByRole('button', { name: /^(Draft|Open) specification$/ }).click()
  if (edit) await editIdeaSpecification()
}

async function openIdeas(): Promise<void> {
  await expect(page.locator('[aria-label="Workspace editors"]')).toBeAttached()
  await page.getByRole('button', { name: 'All Ideas', exact: true }).click()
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Discuss both questions')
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

test('Codex search citations resolve, persist, and recover from retained thread history', async () => {
  const iconRequests: string[] = []
  const iconServer = createServer(async (request, response) => {
    iconRequests.push(request.url ?? '')
    response.writeHead(200, { 'content-type': 'image/png' })
    response.end(await readFile(join(process.cwd(), 'resources', 'favicon.png')))
  }).listen(0, '127.0.0.1')
  await once(iconServer, 'listening')
  const origin = `http://127.0.0.1:${(iconServer.address() as { port: number }).port}`
  await writeFile(join(userData, 'citation-icon-origin'), origin)
  try {
    await openIdeas()
    await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Citation check')
    await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Verify source links')
    await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
    await page.getByRole('textbox', { name: 'Message Codex' }).fill('WEB_CITATIONS')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const messages = page.getByRole('region', { name: 'Conversation messages' })
    const firstSource = messages.getByRole('link', {
      name: 'First source with a very long title that should be truncated in the citation pill',
      exact: true
    })
    const secondSource = messages.getByRole('link', { name: 'Second source', exact: true })
    await expect(firstSource.locator('img')).toHaveAttribute('src', `${origin}/favicon.ico`)
    await expect
      .poll(() =>
        firstSource.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)
      )
      .toBeGreaterThan(0)
    expect(
      await page.evaluate(
        (url) =>
          new Promise((resolve) => {
            const image = new Image()
            image.onload = () => resolve('loaded')
            image.onerror = () => resolve('blocked')
            image.src = url
          }),
        `${origin}/tracking.png`
      )
    ).toBe('blocked')
    expect(iconRequests).not.toContain('/tracking.png')
    await expect(secondSource.locator('svg')).toBeVisible()
    await expect(firstSource).toBeVisible()
    await expect
      .poll(() =>
        firstSource.locator('span').evaluate((element) => element.scrollWidth > element.clientWidth)
      )
      .toBe(true)
    await firstSource.hover()
    await expect(page.getByRole('tooltip')).toHaveText(
      'First source with a very long title that should be truncated in the citation pill'
    )
    await page.mouse.move(0, 0)
    await firstSource.focus()
    await expect(firstSource).toBeFocused()
    await expect(page.getByRole('tooltip')).toHaveText(
      'First source with a very long title that should be truncated in the citation pill'
    )
    await page.screenshot({ path: join(process.cwd(), 'output/playwright/search-citations.png') })
    await expect(
      messages.getByRole('link', {
        name: 'First source with a very long title that should be truncated in the citation pill',
        exact: true
      })
    ).toHaveAttribute('href', `${origin}/first`)
    await expect(
      messages.getByRole('link', {
        name: 'First source with a very long title that should be truncated in the citation pill',
        exact: true
      })
    ).toHaveAttribute('target', '_blank')
    await expect(
      messages.getByRole('link', { name: 'Second source', exact: true })
    ).toHaveAttribute('href', 'http://127.0.0.1:1/second')
    await expect(messages.getByText('Source unavailable', { exact: false })).toBeVisible()
    await expect(messages.getByRole('link', { name: 'Unsafe source', exact: true })).toHaveCount(0)
    await expect(messages.locator('code')).toHaveText(
      '\uE200cite\uE202turn0search0\uE202turn0search1\uE201'
    )
    await app!.close()
    app = undefined
    const path = join(userData, 'persistence', 'app-state.json')
    const state = JSON.parse(await readFile(path, 'utf8'))
    const turn = state.conversations.find(
      (conversation: { id: string }) => conversation.id === state.ideas[0].conversationIds[0]
    ).turns[0]
    expect(turn.citations).toEqual([
      {
        refId: 'turn0search0',
        title: 'First source with a very long title that should be truncated in the citation pill',
        url: `${origin}/first`
      },
      { refId: 'turn0search1', title: 'Second source', url: 'http://127.0.0.1:1/second' }
    ])
    delete turn.citations
    await writeFile(path, JSON.stringify(state))
    await launchApp()
    await page.getByRole('tab', { name: 'Citation check', exact: true }).click()
    await expect(
      page.getByRole('link', {
        name: 'First source with a very long title that should be truncated in the citation pill',
        exact: true
      })
    ).toHaveAttribute('href', `${origin}/first`)
    await expect(page.getByRole('link', { name: 'Second source', exact: true })).toHaveAttribute(
      'href',
      'http://127.0.0.1:1/second'
    )
    await app!.close()
    app = undefined
    const restored = JSON.parse(await readFile(path, 'utf8'))
    const citations = restored.conversations.find(
      (conversation: { id: string }) => conversation.id === restored.ideas[0].conversationIds[0]
    ).turns[0].citations
    expect(citations).toEqual([
      {
        refId: 'turn0search0',
        title: 'First source with a very long title that should be truncated in the citation pill',
        url: `${origin}/first`
      },
      { refId: 'turn0search1', title: 'Second source', url: 'http://127.0.0.1:1/second' }
    ])
  } finally {
    await new Promise<void>((resolve, reject) =>
      iconServer.close((error) => (error ? reject(error) : resolve()))
    )
  }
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
    .getByRole('textbox', { name: 'Message Codex' })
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
  await app!.close()
  app = undefined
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Use indigo for primary actions')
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
      action: 'draft',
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Research one detail')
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
      action: 'focus',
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Make this Idea recently active')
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('FAIL_PROJECT')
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
    .getByRole('textbox', { name: 'Message Codex' })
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Keep task data locally')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  await right.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await right.getByRole('button', { name: 'Keep finding', exact: true }).click()
  await right.getByRole('button', { name: 'Adopt decision', exact: true }).click()
  await right.getByRole('tab', { name: 'Idea', exact: true }).click()
  await right.getByRole('button', { name: 'Track question', exact: true }).click()
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Use JSON')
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Use indigo')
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
      action: 'question',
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
  const message = page.getByRole('textbox', { name: 'Message Codex' })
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Use indigo for primary actions')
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
    .getByRole('textbox', { name: 'Message Codex' })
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
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Investigate local storage')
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
      action: 'review',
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
  await app!.close()
  app = undefined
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
      action: 'question',
      ideaId: idea.id,
      text: 'How are drafts retained?',
      blocking: false
    })
    const draft = await window.api.ideas.request({
      action: 'draft',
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
    .getByRole('textbox', { name: 'Message Codex' })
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
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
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
      action: 'draft',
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

test('GitHub summary shows empty branch and PR states and keeps details available', async () => {
  await createWorkItem('Unstarted task')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(summary).toContainText('No branch created')
  await expect(summary).toContainText('No PR found')
  await expect(summary.getByRole('button', { name: 'Publish branch', exact: true })).toBeDisabled()
  await expect(summary.getByText('Unpublished', { exact: true })).toHaveCount(0)
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  await expect(
    page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  ).toBeVisible()
  await expect(
    page
      .getByRole('complementary', { name: 'Supporting panel', exact: true })
      .getByRole('tab', { name: 'GitHub Pull Request', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
})

test('GitHub integration reuses the CLI account, previews publication, and displays a draft PR', async () => {
  await app!.evaluate(({ ipcMain }) => {
    let connected = false
    let published = false
    let pullRequest: GitHubPullRequest | null = null
    const binding = {
      accountId: 1,
      repositoryId: 5,
      owner: 'octocat',
      repository: 'repo',
      remote: 'origin',
      baseBranch: 'dev'
    }
    const account = {
      id: 1,
      login: 'octocat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/1'
    }
    const approval = { headCommit: 'a'.repeat(40), branch: 'cubit/github-feature', binding }
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'account':
          return { ok: true, account, cliStatus: 'connected' }
        case 'project':
          return {
            ok: true,
            binding: connected ? binding : null,
            remotes: [{ name: 'origin', owner: 'octocat', repository: 'repo' }]
          }
        case 'branchStatus':
          return {
            ok: true,
            publication: {
              state: published ? 'published' : 'unpublished',
              branch: approval.branch,
              localCommit: 'a'.repeat(40),
              remoteCommit: published ? 'a'.repeat(40) : null
            }
          }
        case 'syncWorkItem':
          return { ok: true, connected, branch: approval.branch, pullRequest }
        case 'pullRequests':
          return { ok: true, pullRequests: [] }
        case 'repository':
          return {
            ok: true,
            defaultBranch: 'dev',
            branches: ['dev', 'main', 'release', approval.branch]
          }
        case 'bind':
          if (request.baseBranch !== 'dev')
            return { ok: false, error: 'Use the discovered default branch.' }
          connected = true
          return { ok: true, binding }
        case 'preview':
          return {
            ok: true,
            preview: {
              approval,
              title: 'GitHub feature',
              body: 'Implementation and verification',
              commits: [
                {
                  hash: 'a'.repeat(40),
                  title:
                    'Implement feature with a very long commit title that must truncate inside the expandable commit card instead of scrolling horizontally',
                  files: [
                    { path: 'src/example.ts', added: 12, removed: 3 },
                    { path: 'README.md', added: 1, removed: 0 }
                  ]
                },
                {
                  hash: 'b'.repeat(40),
                  title: 'Prepare publication',
                  files: [{ path: 'package.json', added: 2, removed: 1 }]
                }
              ],
              defaultTargetBranch: 'main'
            }
          }
        case 'publish':
          published = true
          return { ok: true }
        case 'createPullRequest':
          if (!published) return { ok: false, error: 'Publish first' }
          pullRequest = {
            number: 42,
            title: request.title,
            body: request.body,
            draft: request.draft,
            url: 'https://github.com/octocat/repo/pull/42',
            state: 'open',
            headBranch: approval.branch,
            baseBranch: request.baseBranch,
            headCommit: approval.headCommit,
            syncedAt: new Date().toISOString()
          }
          return { ok: true, pullRequest }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('tab', { name: 'Integrations', exact: true }).click()
  await expect(settings.getByRole('textbox', { name: 'GitHub App client ID' })).toHaveCount(0)
  await expect(settings.getByRole('button', { name: 'Connect GitHub', exact: true })).toHaveCount(0)
  await expect(settings.getByText('@octocat', { exact: true })).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'github-account.png') })
  await page.keyboard.press('Escape')
  await createWorkItem('GitHub feature')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(
    summary.getByRole('button', { name: 'Refresh branch status', exact: true })
  ).toBeVisible()
  await expect(
    summary.getByRole('button', { name: 'Refresh PR status', exact: true })
  ).toBeVisible()
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await expect(github).toContainText('cubit/github-feature')
  await expect(github.getByText('GitHub', { exact: true })).toHaveCount(0)
  await expect(github.getByLabel('PR status', { exact: true })).toHaveCount(0)
  await expect(summary.getByLabel('PR status', { exact: true })).toHaveCount(0)
  await expect(github.getByText('Pull Request', { exact: true })).toBeVisible()
  await expect(
    github.getByRole('button', { name: 'Refresh branch status', exact: true })
  ).toBeVisible()
  await expect(github.getByRole('button', { name: 'Refresh PR status', exact: true })).toBeVisible()
  await expect(github.getByRole('button', { name: 'Open details', exact: true })).toHaveCount(0)
  await expect(github.getByRole('button', { name: 'Publish branch', exact: true })).toBeDisabled()
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Set up pull requests', exact: true })
  await expect(setup.getByText('@octocat', { exact: true })).toBeVisible()
  await expect(setup.getByRole('combobox', { name: 'Pull request target branch' })).toHaveValue(
    'dev'
  )
  await expect(setup.getByRole('button', { name: 'Sign in to GitHub', exact: true })).toHaveCount(0)
  await expect(setup.getByRole('button', { name: 'Save settings', exact: true })).toBeEnabled()
  await expect(
    setup.getByRole('button', { name: 'Disconnect repository', exact: true })
  ).toBeDisabled()
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'github-setup.png') })
  await setup.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(setup).not.toBeVisible()
  const placeholder = github.getByText('No pull request linked to this branch.', { exact: true })
  await expect(
    github.getByRole('button', { name: 'Link existing pull request', exact: true })
  ).toBeVisible()
  expect(await placeholder.evaluate((element) => element.nextElementSibling?.textContent)).toBe(
    'Link existing pull request'
  )
  await expect(github).not.toContainText('The task branch exists on GitHub.')
  await summary.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(summary.getByRole('button', { name: 'Publish branch', exact: true })).toBeEnabled()
  await summary.getByRole('button', { name: 'Publish branch', exact: true }).click()
  const branchModal = page.getByRole('dialog', { name: 'Publish branch', exact: true })
  await expect(branchModal).toContainText('octocat/repo')
  await expect(branchModal).toContainText('cubit/github-feature')
  await expect(branchModal).toContainText('Commits since this Work Item')
  await expect(branchModal).toContainText(
    'This will push the accepted changes to GitHub and run hooks. No PR will be created yet.'
  )
  await expect(branchModal.getByRole('textbox', { name: 'Pull request title' })).toHaveCount(0)
  await expect(
    branchModal.getByRole('button', { name: 'Create pull request', exact: true })
  ).toHaveCount(0)
  await branchModal.getByRole('button', { name: /aaaaaaa/ }).click()
  await expect(branchModal.getByText('src/example.ts', { exact: true })).toBeVisible()
  await expect(branchModal.getByText('README.md', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(branchModal.getByRole('link')).toHaveCount(0)
  await expect(branchModal.getByText('+13', { exact: true })).toBeVisible()
  await expect(branchModal.getByText('-3', { exact: true }).first()).toBeVisible()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-branch-modal.png')
  })
  await branchModal.getByRole('button', { name: 'Push changes', exact: true }).click()
  await expect(branchModal).not.toBeVisible()
  await expect(summary).toContainText('No PR found')
  await expect(
    summary.getByRole('button', { name: 'Open Pull Request', exact: true })
  ).toBeEnabled()
  await summary.getByRole('button', { name: 'Open Pull Request', exact: true }).click()
  const publication = page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
  await expect(publication.getByRole('button', { name: 'Push changes', exact: true })).toHaveCount(
    0
  )
  const targetBranch = publication.getByRole('combobox', {
    name: 'Pull request target branch',
    exact: true
  })
  await expect(targetBranch).toHaveValue('main')
  await targetBranch.click()
  await page.getByRole('option', { name: 'release', exact: true }).click()
  await expect(targetBranch).toHaveValue('release')
  await publication.getByRole('textbox', { name: 'Pull request title' }).fill('Reviewed feature')
  await publication
    .getByRole('textbox', { name: 'Pull request description' })
    .fill('## Verification\n\n**Tested changes**\n\n- Build passed\n- Tests passed')
  await expect(
    publication.getByRole('button', { name: 'Create pull request', exact: true })
  ).toBeEnabled()
  await expect(publication.getByRole('checkbox', { name: 'Create as draft' })).toBeChecked()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-publication.png')
  })
  await publication.getByRole('button', { name: 'Create pull request', exact: true }).click()
  await expect(publication).not.toBeVisible()
  await expect(github).toContainText('#42')
  await expect(github.getByLabel('PR status', { exact: true })).toHaveText('draft')
  await expect(summary).toContainText('Reviewed feature')
  await expect(summary.getByLabel('PR status', { exact: true })).toHaveText('draft')
  await expect(
    github.getByRole('button', { name: 'Link existing pull request', exact: true })
  ).toHaveCount(0)
  await expect(
    summary.getByRole('link', { name: 'View pull request', exact: true })
  ).toHaveAttribute('href', 'https://github.com/octocat/repo/pull/42')
  await expect(github).toContainText('Reviewed feature')
  await expect(
    github.getByRole('heading', { level: 3, name: 'Reviewed feature (#42)', exact: true })
  ).toBeVisible()
  await expect(github.getByRole('heading', { name: 'Verification', exact: true })).toBeVisible()
  await expect(github.locator('strong')).toHaveText('Tested changes')
  await expect(github.getByRole('listitem')).toHaveText(['Build passed', 'Tests passed'])
  await expect(github).toContainText('release')
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-pull-request.png')
  })
  await expect(
    github.getByRole('button', { name: 'Review and push changes', exact: true })
  ).toBeEnabled()
  await expect(github.getByRole('link', { name: 'View pull request' })).toHaveAttribute(
    'href',
    'https://github.com/octocat/repo/pull/42'
  )
  for (const state of ['open', 'closed', 'merged'] as const) {
    await app!.evaluate(({ ipcMain }, state) => {
      ipcMain.removeHandler('integrations:github')
      ipcMain.handle('integrations:github', (_event, request: GitHubRequest) =>
        request.action === 'syncWorkItem'
          ? {
              ok: true,
              connected: true,
              branch: 'cubit/github-feature',
              pullRequest: {
                number: 42,
                title: 'Reviewed feature',
                body: 'Tested changes',
                draft: false,
                url: 'https://github.com/octocat/repo/pull/42',
                state,
                headBranch: 'cubit/github-feature',
                baseBranch: 'dev',
                headCommit: 'a'.repeat(40),
                syncedAt: new Date().toISOString()
              }
            }
          : { ok: false, error: 'Unexpected fixture command' }
      )
    }, state)
    await github.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
    await expect(github.getByLabel('PR status', { exact: true })).toHaveText(state)
    await summary.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
    await expect(summary.getByLabel('PR status', { exact: true })).toHaveText(state)
    if (state !== 'open') {
      await expect(
        github.getByRole('button', { name: 'Review and push changes', exact: true })
      ).toBeDisabled()
      await expect(github).toContainText(
        `This pull request ${state === 'merged' ? 'has been merged' : 'is closed'}`
      )
    }
    await page.screenshot({
      path: join(process.cwd(), 'output', 'playwright', `github-pr-${state}.png`)
    })
  }
})

for (const { needsPush, skipReview } of [
  { needsPush: false, skipReview: false },
  { needsPush: true, skipReview: false },
  { needsPush: false, skipReview: true }
]) {
  test(`GitHub PR target discovery retries and renders a sole target as text (unpushed=${needsPush}, review override=${skipReview})`, async () => {
    await app!.evaluate(
      ({ ipcMain }, { needsPush, skipReview }) => {
        const fixture = { attempts: 0, selectedBase: '', pushes: 0, summaries: 0 }
        ;(globalThis as unknown as { prTargetFixture: typeof fixture }).prTargetFixture = fixture
        const binding = {
          accountId: 1,
          repositoryId: 5,
          owner: 'octocat',
          repository: 'repo',
          remote: 'origin',
          baseBranch: 'main'
        }
        const approval = { headCommit: 'a'.repeat(40), branch: 'cubit/single-target', binding }
        ipcMain.removeHandler('integrations:github')
        ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
          switch (request.action) {
            case 'syncWorkItem':
              return { ok: true, connected: true, branch: approval.branch, pullRequest: null }
            case 'branchStatus':
              return {
                ok: true,
                publication: {
                  state: needsPush && fixture.pushes < 2 ? 'unpushed' : 'published',
                  branch: approval.branch,
                  localCommit: approval.headCommit,
                  remoteCommit:
                    needsPush && fixture.pushes < 2 ? 'b'.repeat(40) : approval.headCommit
                }
              }
            case 'preview':
              if (!request.metadataOnly) fixture.summaries++
              if (skipReview && !request.skipReview)
                return {
                  ok: false,
                  error: 'Prepare the completed Review before publishing.',
                  reviewRequired: true
                }
              return {
                ok: true,
                preview: {
                  approval: { ...approval, ...(request.skipReview ? { skipReview: true } : {}) },
                  title: 'Single target',
                  body: 'Description',
                  defaultTargetBranch: 'dev',
                  commits: [
                    {
                      hash: approval.headCommit,
                      title: 'Implement single target',
                      files: [{ path: 'file.ts', added: 1, removed: 0 }]
                    }
                  ]
                }
              }
            case 'repository':
              return ++fixture.attempts === 1
                ? { ok: false, error: 'Could not load target branches.' }
                : { ok: true, branches: [approval.branch, 'dev'], defaultBranch: 'dev' }
            case 'createPullRequest':
              if (skipReview && !request.approval.skipReview)
                throw new Error('Review override approval missing')
              fixture.selectedBase = request.baseBranch
              return {
                ok: true,
                pullRequest: {
                  number: 42,
                  title: request.title,
                  body: request.body,
                  draft: request.draft,
                  url: 'https://github.com/octocat/repo/pull/42',
                  state: 'open',
                  headBranch: approval.branch,
                  baseBranch: request.baseBranch,
                  headCommit: approval.headCommit,
                  syncedAt: new Date().toISOString()
                }
              }
            case 'publish':
              fixture.pushes++
              return needsPush
                ? fixture.pushes === 1
                  ? { ok: false, error: 'Push rejected; no PR created.' }
                  : { ok: true }
                : { ok: false, error: 'Creating a PR must not push.' }
            default:
              return { ok: false, error: 'Unexpected fixture command' }
          }
        })
      },
      { needsPush, skipReview }
    )
    await createWorkItem('Single target')
    const summary = page
      .getByRole('main')
      .getByRole('region', { name: 'Work Item GitHub', exact: true })
    await expect(
      summary.getByRole('button', {
        name: skipReview ? 'Open PR without review' : 'Open Pull Request',
        exact: true
      })
    ).toBeEnabled()
    expect(
      await app!.evaluate(
        () =>
          (globalThis as unknown as { prTargetFixture: { summaries: number } }).prTargetFixture
            .summaries
      )
    ).toBe(0)
    if (skipReview) {
      await expect(
        summary.getByRole('button', { name: 'Open Pull Request', exact: true })
      ).toBeDisabled()
      const force = summary.getByRole('button', { name: 'Open PR without review', exact: true })
      await force.click()
      const warning = page.getByRole('dialog', { name: 'Open PR without review?', exact: true })
      await expect(warning.getByRole('alert')).toContainText('unchecked requirements')
      await page.screenshot({
        path: join(process.cwd(), 'output', 'playwright', 'review-override-warning.png')
      })
      await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(
        page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
      ).toHaveCount(0)
      await force.click()
      await warning.getByRole('button', { name: 'Continue without review', exact: true }).click()
    } else await summary.getByRole('button', { name: 'Open Pull Request', exact: true }).click()
    const modal = page.getByRole('dialog', { name: 'Create Pull Request', exact: true })
    const submit = modal.getByRole('button', {
      name: needsPush ? 'Push changes and create pull request' : 'Create pull request',
      exact: true
    })
    await expect(modal.getByRole('alert')).toContainText('Could not load target branches.')
    await expect(submit).toBeDisabled()
    await modal.getByRole('button', { name: 'Retry loading branches', exact: true }).click()
    await expect(modal.getByText('dev', { exact: true })).toBeVisible()
    await expect(
      modal.getByRole('combobox', { name: 'Pull request target branch', exact: true })
    ).toHaveCount(0)
    if (skipReview)
      await page.screenshot({
        path: join(process.cwd(), 'output', 'playwright', 'review-override-pr.png')
      })
    await submit.click()
    if (needsPush) {
      await expect(modal.getByRole('alert')).toHaveText('Push rejected; no PR created.')
      expect(
        await app!.evaluate(
          () =>
            (globalThis as unknown as { prTargetFixture: { selectedBase: string } }).prTargetFixture
              .selectedBase
        )
      ).toBe('')
      await submit.click()
    }
    await expect(modal).not.toBeVisible()
    expect(
      await app!.evaluate(
        () =>
          (globalThis as unknown as { prTargetFixture: { selectedBase: string; pushes: number } })
            .prTargetFixture
      )
    ).toMatchObject({ selectedBase: 'dev', pushes: needsPush ? 2 : 0 })
  })
}

test('GitHub PR picker searches repository PRs, explains unrelated branches and retries linking', async () => {
  await app!.evaluate(({ ipcMain }) => {
    let linked = false
    let reads = 0
    let links = 0
    const pr: GitHubPullRequest = {
      number: 42,
      title: 'Fix setup',
      body: 'Already on GitHub',
      url: 'https://github.com/octocat/repo/pull/42',
      state: 'open',
      draft: true,
      headBranch: 'cubit/pr-search',
      baseBranch: 'dev',
      headCommit: 'a'.repeat(40),
      syncedAt: new Date().toISOString()
    }
    const option = {
      number: pr.number,
      title: pr.title,
      url: pr.url,
      state: pr.state,
      draft: pr.draft,
      headBranch: pr.headBranch,
      baseBranch: pr.baseBranch,
      linkable: true
    }
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'branchStatus':
          return {
            ok: true,
            publication: {
              state: 'published',
              branch: 'cubit/existing-task',
              localCommit: 'a'.repeat(40),
              remoteCommit: 'a'.repeat(40)
            }
          }
        case 'syncWorkItem':
          return {
            ok: true,
            connected: true,
            branch: pr.headBranch,
            pullRequest: linked ? pr : null
          }
        case 'preview':
          return { ok: false, error: 'Accept the implementation before publishing its changes.' }
        case 'pullRequests':
          if (++reads === 1) return { ok: false, error: 'Could not load repository PRs. Retry.' }
          return {
            ok: true,
            pullRequests: [
              option,
              {
                ...option,
                number: 43,
                title: 'Old unrelated change',
                state: 'merged',
                draft: false,
                headBranch: 'another-task',
                linkable: false
              }
            ]
          }
        case 'linkPullRequest':
          if (request.number !== 42) return { ok: false, error: 'Wrong task branch.' }
          if (++links === 1) return { ok: false, error: 'Could not link PR. Retry.' }
          linked = true
          return { ok: true, pullRequest: pr }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await createWorkItem('GitHub PR search')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await github.getByRole('button', { name: 'Link existing pull request', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Find a pull request', exact: true })
  await expect(picker.getByRole('alert')).toContainText('Could not load repository PRs')
  await picker.getByRole('button', { name: 'Refresh PR list', exact: true }).click()
  const search = picker.getByRole('combobox', { name: 'Repository pull requests', exact: true })
  await search.fill('unrelated')
  await page.getByRole('option', { name: /#43.*Old unrelated change/ }).click()
  await expect(
    picker.getByRole('button', { name: 'Link pull request', exact: true })
  ).toBeDisabled()
  await expect(picker).toContainText('Only a PR from this task’s repository and working branch')
  await search.fill('cubit/pr-search')
  await expect(page.getByRole('option', { name: /#42.*Fix setup/ })).toBeVisible()
  await search.fill('#42')
  await page.getByRole('option', { name: /#42.*Fix setup/ }).click()
  await expect(picker.getByRole('link', { name: 'Open selected PR', exact: true })).toHaveAttribute(
    'href',
    'https://github.com/octocat/repo/pull/42'
  )
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'github-pr-picker.png')
  })
  await picker.getByRole('button', { name: 'Link pull request', exact: true }).click()
  await expect(picker.getByRole('alert')).toContainText('Could not link PR')
  await expect(search).toHaveValue(/#42/)
  await picker.getByRole('button', { name: 'Link pull request', exact: true }).click()
  await expect(picker).not.toBeVisible()
  await expect(github).toContainText('#42')
  await expect(github.getByLabel('PR status', { exact: true })).toHaveText('draft')
})

test('GitHub setup recovers discovery and save failures, resets branches per repository, and cancels safely', async () => {
  await app!.evaluate(({ ipcMain }) => {
    let connected = false
    let discoveryAttempts = 0
    let saveAttempts = 0
    const readiness = { accepted: false }
    ;(globalThis as unknown as { githubReadiness: typeof readiness }).githubReadiness = readiness
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'account':
          return {
            ok: true,
            cliStatus: 'connected',
            account: {
              id: 1,
              login: 'octocat',
              avatarUrl: 'https://avatars.githubusercontent.com/u/1'
            }
          }
        case 'project':
          return {
            ok: true,
            binding: null,
            remotes: [
              { name: 'origin', owner: 'octocat', repository: 'repo' },
              { name: 'upstream', owner: 'octocat', repository: 'other' }
            ]
          }
        case 'repository':
          if (request.remote === 'origin') {
            discoveryAttempts++
            if (discoveryAttempts === 1)
              throw new Error(
                '[{"code":"invalid_union","discriminator":"action","message":"Invalid discriminator value"}]'
              )
            if (discoveryAttempts === 2)
              return {
                ok: false,
                error: 'Could not load branches. Check your connection and retry.'
              }
          }
          return request.remote === 'origin'
            ? { ok: true, defaultBranch: 'dev', branches: ['dev', 'release'] }
            : { ok: true, defaultBranch: 'main', branches: ['main', 'stable'] }
        case 'bind':
          if (request.remote !== 'upstream' || request.baseBranch !== 'main')
            return { ok: false, error: 'The selected branch belongs to a different repository.' }
          if (++saveAttempts === 1)
            return { ok: false, error: 'Repository access changed. Retry saving.' }
          connected = true
          return {
            ok: true,
            binding: {
              accountId: 1,
              repositoryId: 6,
              owner: 'octocat',
              repository: 'other',
              remote: 'upstream',
              baseBranch: 'main'
            }
          }
        case 'branchStatus':
          return {
            ok: true,
            publication: {
              state: 'published',
              branch: 'cubit/existing-task',
              localCommit: 'a'.repeat(40),
              remoteCommit: 'a'.repeat(40)
            }
          }
        case 'syncWorkItem':
          return { ok: true, connected, branch: 'cubit/setup-recovery', pullRequest: null }
        case 'preview':
          if (!readiness.accepted)
            return { ok: false, error: 'Accept the implementation before publishing its changes.' }
          return {
            ok: true,
            preview: {
              approval: {
                headCommit: 'b'.repeat(40),
                branch: 'cubit/setup-recovery',
                binding: {
                  accountId: 1,
                  repositoryId: 6,
                  owner: 'octocat',
                  repository: 'other',
                  remote: 'upstream',
                  baseBranch: 'main'
                }
              },
              title: 'Ready implementation',
              body: 'Verified changes',
              commits: [
                {
                  hash: 'b'.repeat(40),
                  title: 'Accepted changes',
                  files: [{ path: 'example.ts', added: 1, removed: 0 }]
                }
              ],
              defaultTargetBranch: 'main'
            }
          }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await createWorkItem('GitHub setup recovery')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  const setup = page.getByRole('dialog', { name: 'Set up pull requests', exact: true })
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  const repository = setup.getByRole('combobox', { name: 'Repository', exact: true })
  await expect(repository).toHaveValue('')
  await repository.click()
  await page.getByRole('option', { name: /octocat\/repo.*origin/ }).click()
  await expect(setup.getByRole('alert')).toContainText('Fully close and reopen Cubit')
  await expect(setup).not.toContainText('invalid_union')
  await setup.getByRole('button', { name: /Retry/ }).click()
  await expect(setup.getByRole('alert')).toContainText('Could not load branches')
  await setup.getByRole('button', { name: /Retry/ }).click()
  const target = setup.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  await expect(target).toHaveValue('dev')
  await target.fill('release')
  await page.getByRole('option', { name: 'release', exact: true }).click()
  await repository.click()
  await page.getByRole('option', { name: /octocat\/other.*upstream/ }).click()
  await expect(target).toHaveValue('main')
  await setup.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(setup.getByRole('alert')).toContainText('Repository access changed')
  await expect(target).toHaveValue('main')
  await setup.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(setup).not.toBeVisible()
  await expect(
    github.getByRole('button', { name: 'Open Pull Request', exact: true })
  ).toBeDisabled()
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  await expect(repository).toHaveValue('')
  await repository.click()
  await page.getByRole('option', { name: /octocat\/other.*upstream/ }).click()
  await expect(target).toHaveValue('main')
  await setup.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(setup).not.toBeVisible()
  await expect(github).toContainText('Accept the implementation before publishing its changes.')
  await expect(
    github.getByRole('button', { name: 'Open Pull Request', exact: true })
  ).toBeDisabled()
  await app!.evaluate(() => {
    ;(
      globalThis as unknown as { githubReadiness: { accepted: boolean } }
    ).githubReadiness.accepted = true
  })
  await github.getByRole('button', { name: 'Refresh PR status', exact: true }).click()
  await expect(github.getByRole('button', { name: 'Open Pull Request', exact: true })).toBeEnabled()
})

test('GitHub setup shows sign-in before loading repository branches', async () => {
  await app!.evaluate(({ ipcMain }) => {
    let accountChecks = 0
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'account': {
          const connected = ++accountChecks > 1
          return {
            ok: true,
            cliStatus: connected ? 'connected' : 'signed-out',
            account: connected
              ? { id: 1, login: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1' }
              : null
          }
        }
        case 'project':
          return {
            ok: true,
            binding: null,
            remotes: [{ name: 'origin', owner: 'octocat', repository: 'repo' }]
          }
        case 'repository':
          if (accountChecks < 2) return { ok: false, error: 'Branches must wait for sign-in.' }
          return { ok: true, defaultBranch: 'dev', branches: ['dev', 'main'] }
        case 'branchStatus':
          return {
            ok: true,
            publication: {
              state: 'published',
              branch: 'cubit/existing-task',
              localCommit: 'a'.repeat(40),
              remoteCommit: 'a'.repeat(40)
            }
          }
        case 'syncWorkItem':
          return { ok: true, connected: false, branch: 'cubit/sign-in-first', pullRequest: null }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await createWorkItem('GitHub sign-in first')
  const summary = page
    .getByRole('main')
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await summary.getByRole('button', { name: 'Open details', exact: true }).click()
  const github = page
    .getByRole('complementary', { name: 'Supporting panel', exact: true })
    .getByRole('region', { name: 'Work Item GitHub', exact: true })
  await github.getByRole('button', { name: 'Set up pull requests', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Set up pull requests', exact: true })
  await expect(setup.getByRole('button', { name: 'Sign in to GitHub', exact: true })).toBeVisible()
  await expect(setup.getByRole('combobox', { name: 'Repository', exact: true })).toHaveCount(0)
  await expect(
    setup.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  ).toHaveCount(0)
  await setup.getByRole('button', { name: 'Refresh GitHub connection', exact: true }).click()
  await expect(setup.getByText('@octocat', { exact: true })).toBeVisible()
  await expect(
    setup.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  ).toHaveValue('dev')
})

test('GitHub branch publication shares all states across the main window and sidebar', async () => {
  await app!.evaluate(({ ipcMain, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1600, 1000)
    const fixture = {
      state: 'unpublished' as GitHubBranchPublicationStatus['state'],
      attempts: 0,
      createdPRs: 0,
      acceptedPushes: 0
    }
    ;(
      globalThis as unknown as { branchPublicationFixture: typeof fixture }
    ).branchPublicationFixture = fixture
    const publication = (): GitHubBranchPublicationStatus => ({
      state: fixture.state,
      branch: 'cubit/publication-states',
      localCommit: (fixture.state === 'unpushed' ? 'b' : 'a').repeat(40),
      remoteCommit: ['published', 'unpushed'].includes(fixture.state) ? 'a'.repeat(40) : null,
      ...(fixture.state === 'failed'
        ? { error: 'Push failed. Your local work is preserved.' }
        : {}),
      ...(fixture.state === 'unknown'
        ? { error: 'Remote status is unavailable. Check your connection.' }
        : {})
    })
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', async (_event, request: GitHubRequest) => {
      switch (request.action) {
        case 'syncWorkItem':
          return {
            ok: true,
            connected: true,
            branch: 'cubit/publication-states',
            pullRequest: null
          }
        case 'branchStatus':
          return { ok: true, publication: publication() }
        case 'publishBranch':
          if (++fixture.attempts === 1) {
            fixture.state = 'failed'
            return {
              ok: false,
              error: 'Push failed. Your local work is preserved.',
              publication: publication()
            }
          }
          fixture.state = 'publishing'
          await new Promise((resolve) => setTimeout(resolve, 1000))
          fixture.state = 'published'
          return { ok: true, publication: publication() }
        case 'preview':
          return { ok: false, error: 'Accept the implementation before publishing its changes.' }
        case 'publish':
          fixture.acceptedPushes++
          return { ok: false, error: 'Changes must remain manual.' }
        case 'createPullRequest':
          fixture.createdPRs++
          return { ok: false, error: 'PR creation must remain manual.' }
        default:
          return { ok: false, error: 'Unexpected fixture command' }
      }
    })
  })
  await createWorkItem('Publication states')
  const main = page.getByRole('main').getByRole('region', { name: 'Work Item GitHub', exact: true })
  const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const showRight = page.getByRole('button', {
    name: 'Show right side bar (Ctrl+Alt+B)',
    exact: true
  })
  if (await showRight.count()) await showRight.click()
  await right.getByRole('tab', { name: 'GitHub Pull Request', exact: true }).click()
  const sidebar = right.getByRole('region', { name: 'Work Item GitHub', exact: true })
  for (const view of [main, sidebar])
    await expect(view.getByText('Unpublished', { exact: true })).toBeVisible()
  await expect(main.getByRole('button', { name: 'Publish branch', exact: true })).toBeDisabled()
  await expect(main).toContainText('Accept the implementation before publishing its changes.')
  await expect(sidebar.getByRole('button', { name: 'Publish branch', exact: true })).toBeDisabled()
  for (const [state, label] of [
    ['failed', 'Publish failed'],
    ['publishing', 'Publishing'],
    ['published', 'Published'],
    ['unpushed', 'Published (changes not pushed)'],
    ['unknown', 'Status unavailable']
  ] as const) {
    await app!.evaluate((_electron, state) => {
      ;(
        globalThis as unknown as { branchPublicationFixture: { state: string } }
      ).branchPublicationFixture.state = state
    }, state)
    await sidebar.getByRole('button', { name: 'Refresh branch status', exact: true }).click()
    for (const view of [main, sidebar])
      await expect(view.getByText(label, { exact: true })).toBeVisible()
    if (state === 'failed')
      for (const view of [main, sidebar])
        await expect(view).toContainText('Push failed. Your local work is preserved.')
    if (state === 'published')
      await page.screenshot({
        path: join(process.cwd(), 'output', 'playwright', 'github-branch-publication.png')
      })
  }
  const counts = await app!.evaluate(
    () =>
      (
        globalThis as unknown as {
          branchPublicationFixture: { attempts: number; createdPRs: number; acceptedPushes: number }
        }
      ).branchPublicationFixture
  )
  expect(counts).toMatchObject({ attempts: 0, createdPRs: 0, acceptedPushes: 0 })
})

test('GitHub hidden task views stop background requests and visible views poll at most twice a minute', async () => {
  await app!.evaluate(({ ipcMain, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1600, 1000)
    const counts = { branchStatus: 0, workItem: 0 }
    ;(globalThis as unknown as { pollingCounts: typeof counts }).pollingCounts = counts
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request: GitHubRequest) => {
      if (request.action === 'branchStatus') {
        counts.branchStatus++
        return {
          ok: true,
          publication: {
            state: 'published',
            branch: 'cubit/polling',
            localCommit: 'a'.repeat(40),
            remoteCommit: 'a'.repeat(40)
          }
        }
      }
      if (request.action === 'syncWorkItem') {
        counts.workItem++
        return { ok: true, connected: false, branch: 'cubit/polling', pullRequest: null }
      }
      return { ok: false, error: 'Unexpected fixture command' }
    })
  })
  await page.clock.install()
  await createWorkItem('Polling visibility')
  const publication = page.getByRole('main').getByRole('region', {
    name: 'Work Item GitHub',
    exact: true
  })
  await expect(publication.getByText('Published', { exact: true })).toBeVisible()
  const counts = (): Promise<{ branchStatus: number; workItem: number }> =>
    app!.evaluate(() => ({
      ...(globalThis as unknown as { pollingCounts: { branchStatus: number; workItem: number } })
        .pollingCounts
    }))
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await expect(publication).toBeHidden()
  // Let IntersectionObserver deliver the hidden-view notification before advancing timers.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  )
  const hidden = await counts()
  await page.clock.runFor(120000)
  expect(await counts()).toEqual(hidden)
  await page.getByRole('tab', { name: 'Polling visibility', exact: true }).click()
  await expect(publication.getByText('Published', { exact: true })).toBeVisible()
  await expect.poll(async () => (await counts()).branchStatus).toBeGreaterThan(hidden.branchStatus)
  const visible = await counts()
  await page.clock.runFor(60000)
  await expect.poll(async () => (await counts()).branchStatus).toBeGreaterThan(visible.branchStatus)
  expect((await counts()).branchStatus - visible.branchStatus).toBeLessThanOrEqual(2)
})

test('GitHub automatic branch publication preference is enabled by default and can be disabled', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Automatically publish new task branches')
  const toggle = settings.getByRole('switch', {
    name: 'Automatically publish new task branches',
    exact: true
  })
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  const saved = await page.evaluate(
    async () =>
      (await window.api.settings.request({ action: 'read' })).settings['github.autoPublishBranches']
  )
  expect(saved).toBe(false)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Automatically publish new task branches')
  await expect(toggle).not.toBeChecked()
})

test('GitHub pull request target preference defaults to Project and persists source selection', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Default pull request target')
  const target = settings.getByRole('combobox', {
    name: 'Default pull request target',
    exact: true
  })
  await expect(target).toHaveValue('Project default branch')
  await target.click()
  await page.getByRole('option', { name: 'Work Item source branch', exact: true }).click()
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  expect(
    await page.evaluate(
      async () =>
        (await window.api.settings.request({ action: 'read' })).settings['github.pullRequestTarget']
    )
  ).toBe('work-item-source')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Default pull request target')
  await expect(target).toHaveValue('Work Item source branch')
})

test('GitHub settings explain missing and signed-out CLI setup without application configuration', async () => {
  await app!.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', () => ({ ok: true, cliStatus: 'missing', account: null }))
  })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('tab', { name: 'Integrations', exact: true }).click()
  await expect(settings.getByRole('textbox', { name: 'GitHub App client ID' })).toHaveCount(0)
  await expect(
    settings.getByRole('link', { name: 'Install GitHub CLI', exact: true })
  ).toHaveAttribute('href', 'https://cli.github.com/')
  await app!.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', () => ({
      ok: true,
      cliStatus: 'signed-out',
      account: null
    }))
  })
  await settings.getByRole('button', { name: 'Refresh GitHub connection', exact: true }).click()
  await expect(
    settings.getByText('gh auth login --hostname github.com', { exact: true })
  ).toBeVisible()
  await expect(settings.getByText('gh auth setup-git', { exact: true })).toBeVisible()
  await expect(settings.getByRole('button', { name: 'Connect GitHub', exact: true })).toHaveCount(0)
  await app!.evaluate(({ ipcMain }, sessionId) => {
    let connected = false
    let open = false
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', () => ({
      ok: true,
      cliStatus: connected ? 'connected' : 'signed-out',
      account: connected
        ? { id: 1, login: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1' }
        : null
    }))
    ipcMain.removeHandler('terminal:request')
    ipcMain.handle('terminal:request', (event, request: TerminalRequest) => {
      if (request.action === 'githubSignIn') {
        if (open) return { ok: false, error: 'Previous sign-in was not cancelled.' }
        open = true
        return { ok: true, sessionId }
      }
      if (request.action === 'close') open = false
      if (request.action === 'attach')
        event.sender.send('terminal:event', {
          sessionId,
          data: 'Approve access in your browser, then press Enter',
          finished: false
        })
      if (request.action === 'input') {
        connected = true
        event.sender.send('terminal:event', { sessionId, data: 'Signed in', finished: true })
      }
      return { ok: true }
    })
  }, randomUUID())
  await settings.getByRole('button', { name: 'Sign in to GitHub', exact: true }).click()
  const signIn = page.getByRole('dialog', { name: 'Sign in to GitHub', exact: true })
  await expect(signIn.getByText('If the browser does not open', { exact: false })).toBeVisible()
  await expect(signIn.locator('.xterm-screen')).toContainText('Approve access in your browser')
  await signIn.getByRole('button', { name: 'Close GitHub sign-in', exact: true }).click()
  await settings.getByRole('button', { name: 'Sign in to GitHub', exact: true }).click()
  await expect(signIn.locator('.xterm-screen')).toContainText('Approve access in your browser')
  await signIn.locator('textarea').press('Enter')
  await expect(settings.getByText('@octocat', { exact: true })).toBeVisible()
  await expect(signIn).toHaveCount(0)
})

test('font selectors group built-ins before system fonts and apply independent preferences', async () => {
  const nativeFonts = await page.evaluate(async () => {
    const source = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }
    try {
      return (await source.queryLocalFonts?.())?.length ?? 0
    } catch {
      return 0
    }
  })
  expect(nativeFonts).toBeGreaterThan(0)
  await page.evaluate(() => {
    Object.defineProperty(window, 'queryLocalFonts', {
      configurable: true,
      value: async () => [
        { family: 'Zed Test Font' },
        { family: 'Arial' },
        { family: 'Arial' },
        { family: 'Inter' }
      ]
    })
  })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Appearance', exact: true }).click()
  const section = modal.getByRole('region', { name: 'Fonts', exact: true })
  const interfaceFont = section.getByRole('combobox', { name: 'Interface font', exact: true })
  await interfaceFont.click()
  await expect(page.getByRole('option')).toHaveText([
    'JetBrains Mono',
    'Inter',
    'Joan',
    'Atkinson Hyperlegible',
    'Arial',
    'Zed Test Font'
  ])
  await page.getByRole('option', { name: 'Joan', exact: true }).click()
  const chatFont = section.getByRole('combobox', { name: 'Chat font', exact: true })
  await chatFont.fill('Atkinson')
  await page.getByRole('option', { name: 'Atkinson Hyperlegible', exact: true }).click()
  await section
    .getByRole('combobox', { name: 'Code font', exact: true })
    .fill("'Custom Code', monospace")
  await section
    .getByRole('combobox', { name: 'Terminal font family', exact: true })
    .fill('Consolas')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const style = document.documentElement.style
        return ['--font-sans', '--font-chat', '--font-mono'].map((key) =>
          style.getPropertyValue(key)
        )
      })
    )
    .toEqual(['Joan', 'Atkinson Hyperlegible', "'Custom Code', monospace"])
  const settings = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'read' })).settings
  )
  expect(settings['terminal.fontFamily']).toBe('Consolas')
  await page.keyboard.press('Escape')
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const editor = page.locator('.conversation-composer .tiptap').first()
  await expect(editor).toHaveCSS('font-family', '"Atkinson Hyperlegible"')
  await editor.fill('Text')
  await editor.press('End')
  await editor.press('Control+e')
  await editor.pressSequentially('code')
  await expect(editor.locator('code')).toHaveCSS('font-family', '"Custom Code", monospace')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await expect(messages.locator('.chat-content').first()).toHaveCSS(
    'font-family',
    '"Atkinson Hyperlegible"'
  )
  await expect(messages.locator('code').first()).toHaveCSS(
    'font-family',
    '"Custom Code", monospace'
  )
})

test('font selectors retain built-in choices and manual entry when discovery fails', async () => {
  await page.evaluate(() =>
    Object.defineProperty(window, 'queryLocalFonts', {
      value: async () => {
        throw new Error('Unavailable')
      }
    })
  )
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Appearance', exact: true }).click()
  const input = modal.getByRole('combobox', { name: 'Interface font', exact: true })
  await input.click()
  await expect(page.getByRole('option')).toHaveText([
    'JetBrains Mono',
    'Inter',
    'Joan',
    'Atkinson Hyperlegible'
  ])
  await input.fill('My Font, sans-serif')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-sans')))
    .toBe('My Font, sans-serif')
})

test('settings UI and JSON share a local file, recover from invalid external edits, and persist after restart', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('textbox', { name: 'Search settings' }).fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('18')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px')
  const settingsPath = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'read' })).path
  )
  const document = JSON.parse(await readFile(settingsPath, 'utf8'))
  expect(document['appearance.fontSize']).toBe(18)
  expect(document.providers.codex.model).toBe('fake-model')
  expect(document.credential).toBeUndefined()
  const floatingId = randomUUID()
  await page.evaluate((id) => window.api.workspace.open({ id }), floatingId)
  await expect
    .poll(() => app!.windows().some((window) => window.url().endsWith(`#workspace=${floatingId}`)))
    .toBe(true)
  const floating = app!
    .windows()
    .find((window) => window.url().endsWith(`#workspace=${floatingId}`))!
  await expect
    .poll(() => floating.evaluate(() => document.documentElement.style.fontSize))
    .toBe('18px')
  await modal.getByRole('tab', { name: 'JSON', exact: true }).click()
  const json = modal.getByRole('textbox', { name: 'Settings JSON' })
  document['appearance.fontSize'] = 20
  document['sidebar.groupByProject'] = false
  await json.fill(JSON.stringify(document, null, 2))
  await modal.getByRole('button', { name: 'Save JSON', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('20px')
  await expect
    .poll(() => floating.evaluate(() => document.documentElement.style.fontSize))
    .toBe('20px')
  const unsavedJson = JSON.stringify({ ...document, 'terminal.fontSize': 22 })
  await json.fill(unsavedJson)
  await modal.getByRole('tab', { name: 'General', exact: true }).click()
  await modal.getByRole('tab', { name: 'JSON', exact: true }).click()
  await expect(json).toHaveValue(unsavedJson)
  await writeFile(settingsPath, '{broken')
  await expect(modal.getByRole('alert').first()).toContainText('Invalid settings JSON')
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('20px')
  document['appearance.fontSize'] = 19
  await writeFile(settingsPath, JSON.stringify(document))
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('19px')
  await expect
    .poll(() => floating.evaluate(() => document.documentElement.style.fontSize))
    .toBe('19px')
  await expect(modal.getByRole('button', { name: 'Save JSON', exact: true })).toBeDisabled()
  await modal.getByRole('button', { name: 'Reload JSON', exact: true }).click()
  await expect(json).toHaveValue(JSON.stringify(document))
  await modal.getByRole('tab', { name: 'General', exact: true }).click()
  await modal.getByRole('button', { name: 'Reset to default', exact: true }).click()
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px')
  await app!.close()
  app = undefined
  await launchApp()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px')
  const restored = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'read' })).settings
  )
  expect(restored['sidebar.groupByProject']).toBe(false)
})

test('preferences share a save button and confirm unsaved changes on close', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  const search = modal.getByRole('textbox', { name: 'Search settings' })
  await search.fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('18')
  await search.fill('Terminal font size')
  await modal.getByRole('textbox', { name: 'Terminal font size', exact: true }).fill('20')
  await search.fill('UI font size')
  await expect(modal.getByRole('textbox', { name: 'UI font size', exact: true })).toHaveValue('18')
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px')
  await expect(modal.getByRole('button', { name: 'Save', exact: true })).toHaveCount(1)
  await page.keyboard.press('Escape')
  const confirmation = page.getByRole('dialog', { name: 'Unsaved settings', exact: true })
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(modal).toBeVisible()
  await expect(modal.getByRole('textbox', { name: 'UI font size', exact: true })).toHaveValue('18')
  await page.keyboard.press('Escape')
  await confirmation.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(modal).not.toBeVisible()
  const saved = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'read' })).settings
  )
  expect(saved['appearance.fontSize']).toBe(18)
  expect(saved['terminal.fontSize']).toBe(20)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await search.fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('19')
  await page.keyboard.press('Escape')
  await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(modal).not.toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await search.fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('21')
  const path = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'read' })).path
  )
  await writeFile(path, '{broken')
  await expect(modal.getByRole('alert').first()).toContainText('Invalid settings JSON')
  await page.keyboard.press('Escape')
  await confirmation.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(confirmation.getByRole('alert')).toBeVisible()
  await expect(confirmation.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  await expect(modal).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px')
})

async function openProjectCreation(): Promise<void> {
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('E2E project')
}

test('provider settings show remaining quota, keep drafts between providers, and expose readable controls', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 1050))
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Providers', exact: true }).click()
  await expect(
    modal.getByRole('progressbar', { name: '5h limit remaining allowance' })
  ).toHaveAttribute('aria-valuenow', '86')
  await expect(
    modal.getByRole('progressbar', { name: 'Weekly limit remaining allowance' })
  ).toHaveAttribute('aria-valuenow', '98')
  await expect(modal.getByRole('button', { name: 'Save settings', exact: true })).toBeDisabled()
  await modal
    .getByRole('tabpanel', { name: 'Codex', exact: true })
    .getByText('Connection settings', { exact: true })
    .click()
  const home = modal.getByRole('textbox', { name: 'Codex home', exact: true })
  await home.fill('unsaved-home')
  await modal.getByRole('tab', { name: 'Ollama', exact: true }).click()
  await expect(modal.getByRole('progressbar')).toHaveCount(0)
  await expect(modal.getByRole('button', { name: 'Start / connect', exact: true })).toBeDisabled()
  await modal.getByRole('tab', { name: 'Codex', exact: true }).click()
  await expect(home).toHaveValue('unsaved-home')
  await home.fill('')
  const colors = await home.evaluate((node) => ({
    input: getComputedStyle(node).backgroundColor,
    card: getComputedStyle(node.closest('.provider-settings')!).backgroundColor,
    border: getComputedStyle(node).borderTopWidth
  }))
  expect(colors.input).not.toBe(colors.card)
  expect(parseFloat(colors.border)).toBeGreaterThan(0)
  await modal
    .getByRole('tabpanel', { name: 'Codex', exact: true })
    .getByText('Connection settings', { exact: true })
    .click()
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'provider-settings.png')
  })
})

test('project creator initializes an opt-in repository using the saved parent location and editable kebab name', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Default repository location')
  const preference = settings.getByRole('textbox', {
    name: 'Default repository location',
    exact: true
  })
  await expect(preference).toHaveValue('~/CubitProjects')
  const parent = join(userData, 'new repositories')
  await preference.fill(parent)
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).not.toHaveAttribute(
    'data-loading'
  )
  await page.keyboard.press('Escape')
  await expect(settings).not.toBeVisible()

  await openProjectCreation()
  const dialog = page.getByRole('dialog', { name: 'New Project', exact: true })
  const optIn = dialog.getByRole('checkbox', { name: 'Create a new Git repository' })
  await expect(optIn).not.toBeChecked()
  await expect(
    dialog.getByRole('textbox', { name: 'Local repository folder', exact: true })
  ).toHaveValue('')
  await expect(dialog.getByRole('textbox', { name: 'Repository name', exact: true })).toHaveCount(0)
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Python calculator')
  await optIn.check()
  await expect(
    dialog.getByRole('textbox', { name: 'Repository location', exact: true })
  ).toHaveValue(parent)
  const name = dialog.getByRole('textbox', { name: 'Repository name', exact: true })
  await expect(name).toHaveValue('python-calculator')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Python tools')
  await expect(name).toHaveValue('python-tools')
  await name.fill('../escape')
  expect(await name.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false)
  await name.fill('custom-tools')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('My Python tools')
  await expect(name).toHaveValue('custom-tools')
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'repository-creation.png')
  })
  await mkdir(join(parent, 'custom-tools'), { recursive: true })
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('already exists')
  await name.fill('python-tools')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  const destination = join(parent, 'python-tools')
  expect(await readdir(destination)).toEqual(['.git'])
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(state.ok && state.projects[0].name).toBe('My Python tools')
  expect(state.ok && state.projects[0].repositoryLocation).toBe(await realpath(destination))
})

async function createWorkItem(prompt: string, repository = process.cwd()): Promise<void> {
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

async function expectTabIcon(name: string): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true })
  const icon = tab.locator('svg')
  await expect(icon).toHaveCount(1)
  const iconBounds = (await icon.boundingBox())!
  const textBounds = (await tab.getByText(name, { exact: true }).boundingBox())!
  expect(iconBounds.x + iconBounds.width).toBeLessThanOrEqual(textBounds.x)
}

function processTree(rootPid: number): number[] {
  const rows =
    process.platform === 'win32'
      ? JSON.parse(
          execFileSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-Command',
              'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress'
            ],
            { encoding: 'utf8' }
          )
        )
      : execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' })
          .trim()
          .split('\n')
          .map((line) => {
            const [ProcessId, ParentProcessId] = line.trim().split(/\s+/).map(Number)
            return { ProcessId, ParentProcessId }
          })
  const processes = (Array.isArray(rows) ? rows : [rows]) as Array<{
    ProcessId: number
    ParentProcessId: number
  }>
  const descendants: number[] = []
  const parents = [rootPid]
  while (parents.length) {
    const parent = parents.shift()!
    for (const child of processes.filter(({ ParentProcessId }) => ParentProcessId === parent)) {
      descendants.push(child.ProcessId)
      parents.push(child.ProcessId)
    }
  }
  return descendants
}

async function closeAndCheckProcesses(): Promise<void> {
  if (!app) return
  const descendants = processTree(app.process().pid!)
  await app.close()
  app = undefined
  for (let attempt = 0; attempt < 40; attempt++) {
    if (
      descendants.every((pid) => {
        try {
          process.kill(pid, 0)
          return false
        } catch {
          return true
        }
      })
    )
      return
    await delay(50)
  }
  throw new Error('An Electron descendant survived application shutdown.')
}

async function createProject(repository = process.cwd()): Promise<void> {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(repository)
  await dialog.getByRole('button', { name: 'Create' }).click()
}

async function createAndOpenProject(): Promise<void> {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
}

test('workbench panels toggle with VS Code shortcuts and resize by dragging', async () => {
  await createAndOpenProject()
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  const left = page.getByRole('complementary', { name: 'Main navigation' })
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  const terminal = page.getByRole('region', { name: 'Terminal panel' })
  await expect(left).toBeVisible()
  await expect(right).toBeVisible()

  await page.keyboard.press('Control+b')
  await expect(left).toHaveCount(0)
  await page.getByRole('button', { name: 'Show left side bar (Ctrl+B)' }).click()
  await expect(left).toBeVisible()

  await page.keyboard.press('Control+Alt+b')
  await expect(right).toBeHidden()
  await page.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await expect(right).toBeVisible()

  await page.keyboard.press('Control+Backquote')
  await expect(terminal).toBeVisible()
  await page.keyboard.press('Control+j')
  await expect(terminal).toHaveCount(0)
  await page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)' }).click()

  for (const [name, axis, distance] of [
    ['Resize left side bar', 'x', 50],
    ['Resize right side bar', 'x', -50],
    ['Resize terminal panel', 'y', -50]
  ] as const) {
    const handle = page.getByRole('separator', { name })
    const before = Number(await handle.getAttribute('aria-valuenow'))
    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + (axis === 'x' ? distance : 0), y + (axis === 'y' ? distance : 0))
    await page.mouse.up()
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(before)
  }

  const bottomHandle = page.getByRole('separator', { name: 'Resize terminal panel' })
  const restoredHeight = await bottomHandle.getAttribute('aria-valuenow')
  const topSnap = (await bottomHandle.boundingBox())!
  await page.mouse.move(topSnap.x + topSnap.width / 2, topSnap.y + topSnap.height / 2)
  await page.mouse.down()
  await page.mouse.move(topSnap.x + topSnap.width / 2, 38)
  await page.mouse.up()
  await expect(terminal.getByRole('button', { name: 'Restore panel (Ctrl+Shift+J)' })).toBeVisible()
  expect((await terminal.boundingBox())!.y).toBeLessThan(55)
  await terminal.getByRole('button', { name: 'Restore panel (Ctrl+Shift+J)' }).click()
  await expect(bottomHandle).toHaveAttribute('aria-valuenow', restoredHeight!)

  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  for (const [name, panel, restore, edge] of [
    ['Resize left side bar', left, 'Show left side bar (Ctrl+B)', 'left'],
    ['Resize right side bar', right, 'Show right side bar (Ctrl+Alt+B)', 'right'],
    ['Resize terminal panel', terminal, 'Show terminal panel (Ctrl+`)', 'bottom']
  ] as const) {
    const handle = page.getByRole('separator', { name })
    const previousSize = await handle.getAttribute('aria-valuenow')
    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(
      edge === 'left' ? 0 : edge === 'right' ? viewport.width : x,
      edge === 'bottom' ? viewport.height : y
    )
    await page.mouse.up()
    await expect(panel).toHaveCount(0)
    await page.getByRole('button', { name: restore }).click()
    await expect(handle).toHaveAttribute('aria-valuenow', previousSize!)
  }
})

test('terminal sessions support raw input, shell selection, splits, keyboard navigation and panel lifetime', async () => {
  await createAndOpenProject()
  await page.evaluate(() => {
    const state = window as unknown as { terminalTestEvents: { sessionId: string; data: string }[] }
    state.terminalTestEvents = []
    window.api.terminal.onEvent((event) => state.terminalTestEvents.push(event))
  })
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const input = (): ReturnType<Page['locator']> =>
    panel.locator('.xterm:visible .xterm-helper-textarea').last()
  const newTerminal = panel.getByRole('button', {
    name: 'New terminal (Ctrl+Shift+`)',
    exact: true
  })
  const output = (): Promise<string> =>
    page.evaluate(() =>
      (window as unknown as { terminalTestEvents: { data: string }[] }).terminalTestEvents
        .map(({ data }) => data)
        .join('')
    )
  await page.keyboard.press('Control+Backquote')
  await expect(panel).toBeVisible()
  const panelBorder = await page
    .getByRole('complementary', { name: 'Supporting panel' })
    .evaluate((element) => getComputedStyle(element).borderTopWidth)
  await expect(panel).toHaveCSS('border-top-width', panelBorder)
  await expect(newTerminal).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(panel.getByRole('navigation', { name: 'Terminal sessions' })).toHaveCount(0)
  await panel.locator('span[tabindex="0"]').hover()
  await expect(page.getByRole('tooltip')).toContainText('Starting directory:')
  await expect(page.getByRole('tooltip')).toContainText('Rich integration:')
  await page.mouse.move(0, 0)
  await input().pressSequentially('echo cubit_TERMINAL_FIRST')
  await input().press('Enter')
  await expect.poll(output).toContain('cubit_TERMINAL_FIRST')
  await input().press('ArrowUp')
  await input().press('Enter')
  await expect
    .poll(async () => (await output()).split('cubit_TERMINAL_FIRST').length)
    .toBeGreaterThan(2)
  await page.keyboard.press('Control+Shift+5')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await expect(newTerminal).toBeEnabled()
  await expect(panel.getByRole('navigation', { name: 'Terminal sessions' })).toBeVisible()
  const navigationBox = (await panel
    .getByRole('navigation', { name: 'Terminal sessions' })
    .boundingBox())!
  const terminalBox = (await panel.locator('.xterm:visible').last().boundingBox())!
  expect(navigationBox.x).toBeGreaterThanOrEqual(terminalBox.x + terminalBox.width)
  const navigation = panel.getByRole('navigation', { name: 'Terminal sessions' })
  await expect(navigation.getByRole('group', { name: 'Split terminal group' })).toHaveCount(1)
  const terminalNames = await navigation.getByRole('button').allTextContents()
  expect(terminalNames.every((name) => !/^\d+:/.test(name))).toBe(true)
  const spacing = await navigation.evaluate((element) => {
    const style = getComputedStyle(element)
    return [style.paddingLeft, style.paddingRight, style.marginLeft, style.marginRight].map(
      parseFloat
    )
  })
  expect(spacing.slice(0, 3).every((value) => value > 0)).toBe(true)
  expect(spacing[3]).toBe(0)
  await input().focus()
  await expect(input()).toBeFocused()
  const activeBefore = await navigation
    .getByRole('button', { pressed: true })
    .evaluate((element) =>
      Array.from(element.parentElement!.parentElement!.children).indexOf(element.parentElement!)
    )
  await page.keyboard.press('Control+Shift+BracketLeft')
  await expect
    .poll(() =>
      navigation
        .getByRole('button', { pressed: true })
        .evaluate((element) =>
          Array.from(element.parentElement!.parentElement!.children).indexOf(element.parentElement!)
        )
    )
    .not.toBe(activeBefore)
  const hoveredEntry = navigation.getByRole('button', { pressed: true }).locator('..')
  await expect(
    hoveredEntry.getByRole('button', { name: 'Split terminal', exact: true })
  ).toBeHidden()
  await hoveredEntry.hover()
  await expect(
    hoveredEntry.getByRole('button', { name: 'Split terminal', exact: true })
  ).toBeVisible()
  await expect(
    hoveredEntry.getByRole('button', { name: 'Close terminal', exact: true })
  ).toBeVisible()
  await expect(
    panel.getByRole('button', { name: 'Split terminal (Ctrl+Shift+5)', exact: true })
  ).toHaveCount(0)
  await page.screenshot({ path: 'output/playwright/terminal-split-navigation.png' })
  await page.keyboard.press('Control+Shift+Backquote')
  await expect(newTerminal).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await input().press('Control+PageUp')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await page.keyboard.press('Control+Shift+j')
  await expect(panel.getByRole('button', { name: 'Restore panel (Ctrl+Shift+J)' })).toBeVisible()
  await page.keyboard.press('Control+Shift+j')
  await page.keyboard.press('Control+Backquote')
  await expect(panel).toBeHidden()
  await page.keyboard.press('Control+Backquote')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await expect.poll(output).toContain('cubit_TERMINAL_FIRST')
  for (let remaining = 3; remaining > 0; remaining--) {
    if (remaining > 1) {
      const entry = navigation.getByRole('button', { pressed: true }).locator('..')
      await entry.getByRole('button', { pressed: true }).focus()
      await entry.getByRole('button', { name: 'Close terminal', exact: true }).click()
    } else await panel.getByRole('button', { name: 'Close active terminal (Ctrl+Shift+W)' }).click()
  }
  await expect(panel).toBeHidden()
  await page.keyboard.press('Control+Backquote')
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(newTerminal).toBeEnabled()
  await input().pressSequentially('exit')
  await input().press('Enter')
  await expect(panel).toBeHidden()
})

for (const shellName of ['cmd', 'pwsh', 'powershell']) {
  test(`clearing ${shellName} keeps the next command near the top for keyboard and menu actions`, async () => {
    test.skip(process.platform !== 'win32', 'Regression for the Windows ConPTY screen buffer.')
    await createAndOpenProject()
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 900))
    await page.evaluate(() => {
      const state = window as unknown as { clearOutput: string }
      state.clearOutput = ''
      window.api.terminal.onEvent(({ data }) => {
        state.clearOutput += data
      })
    })
    await page.keyboard.press('Control+Backquote')
    const panel = page.getByRole('region', { name: 'Terminal panel' })
    await expect(
      panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
    ).toBeEnabled()
    const profiles = await page.evaluate(() => window.api.terminal.request({ action: 'shells' }))
    const profile = profiles.ok
      ? profiles.shells?.find(({ name }) => name === shellName)
      : undefined
    test.skip(!profile, `${shellName} is not installed.`)
    if (profiles.ok && profile?.id !== profiles.shells?.[0]?.id) {
      await panel.getByRole('button', { name: 'Select shell for new terminal' }).click()
      await page.getByRole('menuitem', { name: shellName, exact: true }).click()
      await expect(
        panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
      ).toBeEnabled()
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { clearOutput: string }).clearOutput))
        .toContain(']133;A')
    }
    const command = (token: string): string =>
      shellName === 'cmd'
        ? `echo ${[...token].map((character) => `^${character}`).join('')}`
        : `Write-Output ('${token.slice(0, 6)}' + '${token.slice(6)}')`
    const input = panel.locator('.xterm:visible .xterm-helper-textarea')
    const occurrences = (token: string): Promise<number> =>
      page.evaluate(
        (value) =>
          (window as unknown as { clearOutput: string }).clearOutput.split(value).length - 1,
        token
      )
    const cursorRow = (): Promise<number> =>
      input.evaluate((element) => parseFloat(element.style.top) / parseFloat(element.style.height))
    for (const method of ['keyboard', 'menu']) {
      for (let index = 0; index < 6; index++) {
        const token = `BEFORE_${method}_${index}`
        await input.pressSequentially(command(token))
        await input.press('Enter')
        await expect.poll(() => occurrences(token)).toBeGreaterThanOrEqual(1)
      }
      const token = `AFTER_${method}`
      const nextCommand = command(token)
      // Exercise PSReadLine's input preservation as well as clearing an empty prompt.
      const prefix = shellName === 'cmd' ? '' : nextCommand.slice(0, 8)
      await input.pressSequentially(prefix)
      if (method === 'keyboard') await input.press('Control+Shift+K')
      else {
        await panel
          .getByRole('button', { name: 'Terminal commands and keyboard shortcuts' })
          .click()
        await page.getByRole('menuitem', { name: 'Clear terminal', exact: false }).click()
      }
      await input.pressSequentially(nextCommand.slice(prefix.length))
      await expect.poll(cursorRow).toBeLessThanOrEqual(1)
      await input.press('Enter')
      await expect.poll(() => occurrences(token)).toBeGreaterThanOrEqual(1)
      await expect.poll(cursorRow).toBeLessThanOrEqual(3)
    }
  })
}

test('terminal close shortcut targets the focused pane before focus state commits', async () => {
  await createAndOpenProject()
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const ready = panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  await expect(ready).toBeEnabled()
  const retained = await rememberTerminal(page, panel)
  await page.keyboard.press('Control+Shift+5')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await expect(ready).toBeEnabled()
  const splitPaneId = await panel
    .locator('[data-terminal-id]:visible')
    .last()
    .getAttribute('data-terminal-id')
  // xterm's IME input can remain 0x0 until its cursor is laid out.
  await page.addStyleTag({
    content: `[data-terminal-id="${splitPaneId}"] .xterm-helper-textarea { width: 0 !important; height: 0 !important; }`
  })
  const inputs = panel.locator('.xterm:visible .xterm-helper-textarea')
  await expect(inputs).toHaveCount(2)
  await inputs.first().focus()
  await expect(inputs.first()).toBeFocused()
  await inputs.last().evaluate((element) => {
    ;(element as HTMLTextAreaElement).focus()
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'W',
        code: 'KeyW',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true
      })
    )
  })
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expectTerminalRetained(page, retained)
})

test('terminal close shortcut sees a new pane during its initial focus effect', async () => {
  await createAndOpenProject()
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const ready = panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  const retainedId = await panel.locator('[data-terminal-id]').getAttribute('data-terminal-id')
  // The first pane can mount while its shell is still starting.
  await expect(ready).toBeEnabled()
  await page.evaluate((retainedId) => {
    const nativeFocus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options?: FocusOptions): void {
      nativeFocus.call(this, options)
      const paneId = this.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId
      if (!this.matches('.xterm-helper-textarea') || !paneId || paneId === retainedId) return
      HTMLElement.prototype.focus = nativeFocus
      document.documentElement.dataset.closeOnPaneFocus = 'dispatched'
      this.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'W',
          code: 'KeyW',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true
        })
      )
    }
  }, retainedId)
  await page.keyboard.press('Control+Shift+5')
  await expect(page.locator('html')).toHaveAttribute('data-close-on-pane-focus', 'dispatched')
  await expect(ready).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(panel.locator(`[data-terminal-id="${retainedId}"] .xterm`)).toBeVisible()
})

test('Project terminals survive navigation and start other installed shell profiles', async () => {
  await createAndOpenProject()
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const newTerminal = panel.getByRole('button', {
    name: 'New terminal (Ctrl+Shift+`)',
    exact: true
  })
  await page.keyboard.press('Control+Shift+Backquote')
  await expect(newTerminal).toBeEnabled()
  const retained = await rememberTerminal(page, panel)
  await openProjectCreation()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('Other project')
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Local repository folder' })
    .fill(process.cwd())
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  const projects = page.getByRole('region', { name: 'Projects', exact: true })
  await projects.getByRole('button', { name: 'Other project', exact: true }).dblclick()
  await expect(newTerminal).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(retained.pane).toBeHidden()
  await projects.getByRole('button', { name: 'E2E project', exact: true }).click()
  await expectTerminalRetained(page, retained)
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await page.evaluate(() => {
    const state = window as unknown as { terminalProfileOutput: string }
    state.terminalProfileOutput = ''
    window.api.terminal.onEvent(({ data }) => {
      state.terminalProfileOutput += data
    })
  })
  const shells = await page.evaluate(() => window.api.terminal.request({ action: 'shells' }))
  expect(shells.ok).toBe(true)
  const alternate = shells.ok ? shells.shells?.[1] : undefined
  if (alternate) {
    await panel.getByRole('button', { name: 'Select shell for new terminal' }).click()
    await page.getByRole('menuitem', { name: alternate.name, exact: true }).click()
    await expect(newTerminal).toBeEnabled()
    await expect(
      panel
        .getByRole('navigation', { name: 'Terminal sessions' })
        .getByRole('button', { pressed: true })
    ).toHaveText(alternate.name)
    const navigation = panel.getByRole('navigation', { name: 'Terminal sessions' })
    const originalEntry = navigation.locator('button[aria-pressed="false"]').locator('..')
    await originalEntry.getByRole('button', { pressed: false }).focus()
    await originalEntry.getByRole('button', { name: 'Split terminal', exact: true }).click()
    await expect(panel.locator('.xterm:visible')).toHaveCount(2)
    await expect(newTerminal).toBeEnabled()
    await expect(
      navigation
        .getByRole('group', { name: 'Split terminal group' })
        .getByRole('button', { pressed: true })
    ).toHaveText(
      await navigation
        .getByRole('group', { name: 'Split terminal group' })
        .locator('button[aria-pressed="false"]')
        .innerText()
    )
    await panel.locator('.xterm:visible .xterm-helper-textarea').last().press('Control+Shift+W')
    await navigation.getByRole('button', { name: alternate.name, exact: true }).click()
    const input = panel.locator('.xterm:visible .xterm-helper-textarea')
    await input.pressSequentially('echo cubit_ALTERNATE_SHELL')
    await input.press('Enter')
    if (alternate.name === 'pwsh' || alternate.name === 'powershell') {
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { terminalProfileOutput: string }).terminalProfileOutput
          )
        )
        .toContain(']133;A')
      await panel.locator('span[tabindex="0"]').hover()
      await expect(
        page.getByRole('tooltip').filter({ hasText: 'Rich integration: Available' }).first()
      ).toBeVisible()
      await page.mouse.move(0, 0)
      await input.pressSequentially('1..80 | ForEach-Object { "scroll $_" }')
      await input.press('Enter')
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { terminalProfileOutput: string }).terminalProfileOutput
          )
        )
        .toContain('scroll 80')
    }
    await input.press('Control+Shift+Home')
    await input.press('Control+Shift+End')
    await input.press('Control+Shift+K')
    await input.press('Control+Shift+W')
    await expectTerminalRetained(page, retained)
    await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toBeVisible()
  }
  await page.screenshot({ path: 'output/playwright/terminal-panel.png' })
})

test('left sidebar keeps its controls visible at its minimum width', async () => {
  const sidebar = page.getByRole('complementary', { name: 'Main navigation' })
  const handle = page.getByRole('separator', { name: 'Resize left side bar' })
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 32, y)
  await page.mouse.move(x - 2, y)
  await page.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', '224')
  for (const name of ['Conversations', 'Projects']) {
    await expect(sidebar.getByRole('region', { name })).toHaveCSS('overflow-x', 'hidden')
  }
  const sidebarBox = (await sidebar.boundingBox())!
  for (const name of [
    'Recent conversations',
    'Grouped conversations',
    'Recent Ideas',
    'Ideas by project',
    'New Idea',
    'Inbox'
  ]) {
    const controlBox = (await sidebar.getByRole('button', { name, exact: true }).boundingBox())!
    expect(controlBox.x).toBeGreaterThanOrEqual(sidebarBox.x)
    expect(controlBox.x + controlBox.width).toBeLessThanOrEqual(sidebarBox.x + sidebarBox.width)
  }
})

for (const [side, panelName, minimumSize, shortcut, inwardKey, outwardKey] of [
  ['left', 'Main navigation', 224, 'Control+b', 'ArrowRight', 'ArrowLeft'],
  ['right', 'Supporting panel', 160, 'Control+Alt+b', 'ArrowLeft', 'ArrowRight'],
  ['bottom', 'Terminal panel', 120, 'Control+Backquote', 'ArrowUp', 'ArrowDown']
] as const) {
  test(`${side} panel snaps at half its minimum and reopens during the same drag`, async () => {
    if (side === 'bottom') await createAndOpenProject()
    if (side === 'bottom')
      await page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)' }).click()
    const sidebar = page.getByRole(side === 'bottom' ? 'region' : 'complementary', {
      name: panelName
    })
    const handle = page.getByRole('separator', {
      name: side === 'bottom' ? 'Resize terminal panel' : `Resize ${side} side bar`
    })
    const panelBox = (await sidebar.boundingBox())!
    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const move = (size: number): Promise<void> =>
      side === 'bottom'
        ? page.mouse.move(x, panelBox.y + panelBox.height - size)
        : page.mouse.move(
            side === 'left' ? panelBox.x + size : panelBox.x + panelBox.width - size,
            y
          )
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (const size of [minimumSize, minimumSize - 1, minimumSize / 2]) {
      await move(size)
      await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    }
    await expect(sidebar).toHaveCSS('overflow-x', 'hidden')
    await move(minimumSize / 2 - 1)
    await expect(sidebar).toHaveCount(0)
    await expect(handle).toHaveAttribute('aria-valuenow', '0')
    await move(minimumSize / 2)
    await expect(sidebar).toBeVisible()
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    await move(minimumSize / 2 - 1)
    await page.mouse.up()
    await expect(sidebar).toHaveCount(0)
    const edgeBox = (await handle.boundingBox())!
    await page.mouse.move(edgeBox.x + edgeBox.width / 2, edgeBox.y + edgeBox.height / 2)
    await page.mouse.down()
    await move(minimumSize)
    await page.mouse.up()
    await expect(sidebar).toBeVisible()
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    await handle.focus()
    await page.keyboard.press(outwardKey)
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
    await page.keyboard.press(shortcut)
    await expect(sidebar).toHaveCount(0)
    await handle.focus()
    await page.keyboard.press(inwardKey)
    await expect(sidebar).toBeVisible()
    await expect(handle).toHaveAttribute('aria-valuenow', String(minimumSize))
  })
}

test('search shortcut and sidebar control focus the search input', async () => {
  const shortcut = process.platform === 'darwin' ? 'Meta+k' : 'Control+k'
  const sidebarSearch = page.getByRole('textbox', { name: 'Search', exact: true })
  await expect(sidebarSearch).toHaveAttribute(
    'aria-keyshortcuts',
    process.platform === 'darwin' ? 'Meta+P' : 'Control+P'
  )

  await page.evaluate(() => {
    document.addEventListener('keydown', (event) => event.stopPropagation(), { once: true })
  })
  await page.keyboard.press(shortcut)
  const searchInput = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
  await expect(searchInput).toBeFocused()
  const searchDialog = page.getByRole('dialog', { name: 'Search' })
  await expect(searchDialog.getByRole('heading')).toHaveCount(0)
  await expect(searchDialog.getByRole('button', { name: 'Close' })).toHaveCount(0)
  await expect(searchDialog.getByRole('button', { name: 'Search all types' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  for (const name of ['Search projects', 'Search work items', 'Search conversations']) {
    await searchDialog.getByRole('button', { name, exact: true }).click()
    await expect(searchDialog.getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  }
  await searchDialog.getByRole('button', { name: 'Search all types' }).click()
  await page.keyboard.press('Escape')

  await sidebarSearch.click()
  await expect(searchInput).toBeFocused()
})

test('search fuzzy toggle resets to the saved preference on every opening', async () => {
  await page.evaluate(async (repositoryLocation) => {
    const reply = await window.api.projects.request({
      action: 'create',
      name: 'Hello world',
      description: '',
      color: 'var(--color-foreground)',
      repositoryLocation
    })
    if (!reply.ok) throw new Error(reply.error)
  }, process.cwd())
  await page.reload()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const section = settings.getByRole('region', { name: 'Search', exact: true })
  const preference = section.getByRole('switch', { name: 'Fuzzy search by default' })
  await expect(preference).toBeChecked()
  await preference.uncheck()
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).not.toHaveAttribute(
    'data-loading'
  )
  await page.keyboard.press('Escape')

  const shortcut = process.platform === 'darwin' ? 'Meta+k' : 'Control+k'
  const fuzzy = page
    .getByRole('dialog', { name: 'Search', exact: true })
    .getByRole('button', { name: 'Fuzzy search', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Search', exact: true })
  const result = dialog.getByRole('button', { name: 'Hello world' })
  for (const preferred of [false, true]) {
    await page.evaluate(async (value) => {
      await window.api.settings.request({ action: 'patch', patch: { 'search.fuzzy': value } })
    }, preferred)
    await page.keyboard.press(shortcut)
    await expect(fuzzy).toHaveAttribute('aria-pressed', String(preferred))
    await dialog.getByRole('textbox').fill('hell wld')
    await expect(result).toHaveCount(preferred ? 1 : 0)
    await fuzzy.click()
    await expect(fuzzy).toHaveAttribute('aria-pressed', String(!preferred))
    await expect(result).toHaveCount(preferred ? 0 : 1)
    await page.keyboard.press('Escape')
    await page.keyboard.press(shortcut)
    await expect(fuzzy).toHaveAttribute('aria-pressed', String(preferred))
    await expect(result).toHaveCount(preferred ? 1 : 0)
    await page.keyboard.press('Escape')
  }
})

test('Project creation keeps an actionable repository failure open for correction', async () => {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByRole('button', { name: 'Browse local repository folders' })
  ).toBeVisible()
  const repository = dialog.getByRole('textbox', { name: 'Local repository folder' })
  await repository.fill(join(userData, 'missing'))
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(dialog.getByRole('alert')).toContainText('does not exist')

  await repository.fill(process.cwd())
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(
    page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'E2E project', exact: true })
  ).toBeVisible()
})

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
  const planningCard = conversations.getByRole('button', { name: 'Open planning conversation' })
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
  const bound = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return window.api.conversations.request({
      action: 'bindWorkItem',
      workItemId: state.workItems[0].id
    })
  })
  expect(bound.ok && bound.conversation?.turns).toEqual([])
  await expect(planningCard).toBeEnabled()
  await details.getByRole('switch', { name: 'Assistance mode' }).uncheck()
  await expect(conversations).toHaveCount(0)
  await details.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect(planningCard).toBeEnabled()
  await planningCard.click()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
})

test('ClickUp real-service journey connects, previews publication and import, and retains offline conflicts and scope proposals', async () => {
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
  await installClickUpJourney(app!, process.cwd())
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
  await changeClickUpJourney(app!, { offline: true })
  await details.getByRole('button', { name: 'Upload ClickUp changes', exact: true }).click()
  await expect(details.getByLabel('Pending ClickUp edit')).toContainText('pending')
  await changeClickUpJourney(app!, {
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
  await details.getByRole('button', { name: 'Discard ClickUp changes', exact: true }).click()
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
        window.webContents.send('workspace:projects-changed', state)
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
        error: null,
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
  const upload = details.getByRole('button', { name: 'Upload ClickUp changes', exact: true })
  const discard = details.getByRole('button', { name: 'Discard ClickUp changes', exact: true })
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
  await expect(
    details.getByRole('combobox', { name: 'ClickUp priority', exact: true })
  ).toHaveValue('High')
  await expect(details.getByRole('link', { name: 'Open in ClickUp' })).toHaveAttribute(
    'href',
    item.externalTask.url
  )
  await expect(upload).toBeDisabled()
  await expect(discard).toBeDisabled()
  const status = details.getByRole('combobox', { name: 'ClickUp status', exact: true })
  await expect(status).toBeEnabled()
  await expect(status).toHaveValue('Open')
  const assignees = details.getByRole('button', { name: 'ClickUp assignees', exact: true })
  const priorityField = details.getByRole('combobox', { name: 'ClickUp priority', exact: true })
  const dateField = details.getByLabel('ClickUp due date', { exact: true })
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
  const dueDate = details.getByLabel('ClickUp due date', { exact: true })
  await dueDate.fill('2026-11-12')
  await dueDate.blur()
  await details.getByRole('button', { name: 'ClickUp assignees', exact: true }).click()
  await details.getByRole('textbox', { name: 'Search assignees', exact: true }).fill('Pat')
  await details.getByRole('checkbox', { name: 'Pat', exact: true }).check()
  await details.getByRole('button', { name: 'ClickUp assignees', exact: true }).click()
  const priority = details.getByRole('combobox', { name: 'ClickUp priority', exact: true })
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
  await details.getByRole('button', { name: 'ClickUp assignees', exact: true }).click()
  await details.getByRole('button', { name: 'Clear assignees', exact: true }).click()
  await details.getByRole('button', { name: 'Assign me', exact: true }).click()
  await details.getByRole('button', { name: 'ClickUp assignees', exact: true }).click()
  await status.click()
  await page.getByRole('option', { name: 'Done', exact: true }).click()
  await status.blur()
  await name.fill('Content draft')
  await discard.click()
  await expect(status).toHaveValue('Building')
  await expect(
    details.getByRole('button', { name: 'ClickUp assignees', exact: true })
  ).toContainText('Pat')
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

test('work item timeline filters levels and keeps details collapsed', async () => {
  await createWorkItem('Timeline levels')
  await app!.close()
  app = undefined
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

test('built app restores the Project Conversation without renderer execution authority', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()

  await restoreProjectConversation(page)

  await expect(page.getByRole('heading', { name: 'New Conversation' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeVisible()
  await expect(send).toBeDisabled()
})

test('Conversation sends with the keyboard', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const target = page.getByRole('combobox', { name: 'Model Target' })
  await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await target.hover()
  await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await target.click()
  const readTriggerAppearance = (element: HTMLElement): Record<string, string> => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
      fontWeight: style.fontWeight,
      boxShadow: style.boxShadow
    }
  }
  const modelOpenAppearance = await target.evaluate(readTriggerAppearance)
  expect(modelOpenAppearance.backgroundColor).toBe(
    await page.locator('body').evaluate((element) => getComputedStyle(element).backgroundColor)
  )
  expect(await target.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(
    'rgba(0, 0, 0, 0)'
  )
  const search = page.getByRole('textbox', { name: 'Search models' })
  await expect(search).toBeFocused()
  const providerHeader = page
    .getByRole('group', { name: 'Codex', exact: true })
    .getByRole('button', { name: 'Codex', exact: true })
  expect(
    await providerHeader.evaluate((element) => Number(getComputedStyle(element).fontWeight))
  ).toBeGreaterThanOrEqual(600)
  expect(
    await providerHeader.evaluate((element) => getComputedStyle(element).backgroundColor)
  ).not.toBe('rgba(0, 0, 0, 0)')
  await expect(
    page
      .getByRole('group', { name: 'Codex', exact: true })
      .getByRole('option', { name: /Fake Model/ })
  ).toBeVisible()
  await search.fill('no matching model')
  await expect(page.getByText('No models found')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Codex', exact: true })).toHaveCount(0)
  await search.fill('Fake Model')
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await target.click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('option', { name: /Fake Model/ })).toHaveAttribute(
    'data-combobox-active',
    'true'
  )
  await expect(page.getByRole('option', { name: /Fake Model/ })).toHaveAttribute(
    'data-combobox-selected',
    'true'
  )
  await search.press('Escape')
  await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const effort = page.getByRole('combobox', { name: 'Reasoning effort' })
  await effort.click()
  expect(await effort.evaluate(readTriggerAppearance)).toEqual(modelOpenAppearance)
  await page.getByRole('option', { name: 'High', exact: true }).click()
  await expect(effort).toHaveValue('High')
  await target.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await expect(effort).toHaveValue('High')
  const permission = page.getByRole('combobox', { name: 'Permission level' })
  await page.mouse.move(0, 0)
  const idleBackground = await permission.evaluate(
    (element) => getComputedStyle(element).backgroundColor
  )
  await permission.hover()
  expect(await permission.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    idleBackground
  )
  await permission.click()
  expect(await permission.evaluate(readTriggerAppearance)).toEqual(modelOpenAppearance)
  await permission.press('Escape')

  const composer = page.getByRole('textbox', { name: 'Message Codex' })
  await composer.fill('Inspect this')
  await composer.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
})

test('Project preset inspection and replacement persist and dispatch the selected installed method', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Skills')
  const flow = page.getByRole('region', { name: 'Prescribed skill flow' })
  await expect(flow).toContainText('Planning → Implementation → Review remains fixed')
  await flow.getByRole('button', { name: /^Cubit adaptations/ }).click()
  const planningDetails = flow.getByRole('article', { name: 'planning step' })
  await planningDetails.getByRole('button', { name: 'Inputs & approval', exact: true }).click()
  await expect(planningDetails.getByText('Existing Planning acceptance')).toBeVisible()
  await expect(planningDetails.getByText('to-spec', { exact: true })).toBeVisible()
  await expect(flow.getByText(/Agents never commit/)).toBeVisible()
  await flow.getByRole('button', { name: /^Cubit adaptations/ }).click()
  const planning = flow.getByRole('combobox', { name: 'planning skill', exact: true })
  await planning.click()
  await page.getByRole('option', { name: /^docs · repo/ }).click()
  await expect(flow).toContainText('Revision 1')
  await planning.click()
  await page.getByRole('option', { name: /^review · repo/ }).click()
  await expect(flow).toContainText('Revision 2')
  await page.reload()
  await openProjectSection('Skills')
  await expect(flow.getByRole('combobox', { name: 'planning skill', exact: true })).toHaveValue(
    /^review · repo/
  )
  const selection = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const preset = state.projects[0].skillPreset!
    const method = preset.selections.planning!
    const result = await window.api.conversations.request({
      action: 'send',
      projectId: state.projects[0].id,
      prompt: `$${method.name}@${method.id} inspect this`
    })
    if (!result.ok) throw new Error(result.error)
    return { conversationId: result.conversation!.id, skillId: method.id }
  })
  await expect
    .poll(async () =>
      page.evaluate(async ({ conversationId }) => {
        const reply = await window.api.conversations.request({ action: 'read', conversationId })
        return reply.ok ? reply.conversation?.turns.at(-1)?.method?.dispatched : []
      }, selection)
    )
    .toEqual([selection.skillId])
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/prescribed-skill-flow.png'),
    fullPage: true
  })
})

test('Matt and Superpowers presets can be selected and survive reload', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Skills')
  const flow = page.getByRole('region', { name: 'Prescribed skill flow' })
  const presets = flow.getByRole('combobox', { name: 'Workflow preset' })
  await expect(presets).toHaveValue('Matt')
  await presets.click()
  await page.getByRole('option', { name: 'Matt', exact: true }).click()
  await expect(flow).toContainText('Revision 1')
  await presets.click()
  await page.getByRole('option', { name: 'Superpowers', exact: true }).click()
  await expect(flow).toContainText('Superpowers v1')
  await expect(flow).toContainText('Revision 2')
  const planning = flow.getByRole('article', { name: 'planning step' })
  await planning.getByRole('button', { name: 'Inputs & approval', exact: true }).click()
  await expect(planning.getByText('superpowers:writing-plans', { exact: true })).toBeVisible()
  await page.reload()
  await openProjectSection('Skills')
  await expect(presets).toHaveValue('Superpowers')
  await presets.click()
  await page.getByRole('option', { name: 'Matt', exact: true }).click()
  await expect(flow).toContainText('Matt v1')
  await expect(flow).toContainText('Revision 3')
})

test('preset diagnostics stay collapsed, filter by status, and reveal individual package details', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 1000))
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Skills')
  const flow = page.getByRole('region', { name: 'Prescribed skill flow' })
  await expect(flow.getByRole('article')).toHaveCount(6)
  await expect(flow.getByRole('textbox', { name: 'Search installed skills' })).not.toBeVisible()
  await expect(flow.getByText(/requires unsupported runtime tools/)).not.toBeVisible()
  await flow.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/prescribed-flow-readable.png')
  })
  const diagnostics = flow.getByRole('button', { name: /^Installed skill diagnostics/ })
  await expect(diagnostics).toContainText('4 installed · 2 ready · 1 blocked')
  await diagnostics.click()
  await flow.getByRole('button', { name: 'Blocked (1)', exact: true }).click()
  const blocked = flow.getByRole('button', { name: /template-with-a-long-skill-name/ })
  await expect(blocked).toBeVisible()
  await expect(flow.getByRole('button', { name: /^docs repo/ })).not.toBeVisible()
  await blocked.click()
  await expect(flow.getByText(/requires unsupported runtime tools: delegation/)).toBeVisible()
  await expect(flow.getByText(/skills[\\/]blocked[\\/]SKILL.md/)).toBeVisible()
  const search = flow.getByRole('textbox', { name: 'Search installed skills' })
  await search.fill('not-an-installed-skill')
  await expect(flow.getByText('No matching skills.', { exact: true })).toBeVisible()
  await search.fill('template')
  await expect(blocked).toBeVisible()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 700))
  await blocked.scrollIntoViewIfNeeded()
  const width = await blocked.evaluate((element) => ({
    element: element.getBoundingClientRect().width,
    parent: element.parentElement!.getBoundingClientRect().width
  }))
  expect(width.element).toBeLessThanOrEqual(width.parent)
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/prescribed-diagnostics-narrow.png')
  })
})

test('chat skill autocomplete inserts a chip and invokes the skill natively', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message Codex' })
  await composer.fill('$no-such-skill')
  await expect(page.getByText('No matching skills.', { exact: true })).toBeVisible()
  await composer.press('Escape')
  await expect(page.getByRole('listbox', { name: 'Skills' })).toHaveCount(0)
  await composer.fill('$rev')
  const option = page.getByRole('option', { name: /\$review/ })
  await expect(option).toBeVisible()
  await expect(option).toContainText('Review this change')
  await composer.press('ArrowDown')
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="review"]')).toHaveText('$review · repo')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await composer.fill('/')
  await expect(option).toBeVisible()
  await composer.pressSequentially('rev')
  await expect(option).toBeVisible()
  await expect(page.getByRole('option', { name: /\$docs/ })).toHaveCount(0)
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="review"]')).toHaveText('$review · repo')
  await composer.fill('/skill:rev')
  await expect(option).toBeVisible()
  await composer.press('Tab')
  await expect(composer.locator('[data-skill="review"]')).toBeVisible()
  await composer.press('Backspace')
  await composer.press('Backspace')
  await expect(composer.locator('[data-skill="review"]')).toHaveCount(0)
  await composer.fill('$')
  await option.click()
  await composer.pressSequentially('inspect this $doc')
  await page.getByRole('option', { name: /\$docs/ }).click()
  await expect(composer.locator('[data-skill="docs"]')).toHaveText('$docs · repo')
  await composer.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
  await expect(composer).toHaveText('')
})

test('composer handles repeated letter and deletion keydowns without losing text', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message Codex' })
  await expect(page.getByText('Ask Codex...', { exact: true })).toBeVisible()
  await composer.click()
  for (let count = 1; count <= 60; count++) {
    await page.keyboard.down('a')
    if (count % 10 === 0) await expect(composer).toHaveText('a'.repeat(count))
  }
  await page.keyboard.up('a')
  for (let count = 59; count >= 0; count--) {
    await page.keyboard.down('Backspace')
    if (count % 10 === 0) await expect(composer).toHaveText('a'.repeat(count))
  }
  await page.keyboard.up('Backspace')
  await expect(page.getByText('Ask Codex...', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await composer.pressSequentially('word '.repeat(30))
  await page.keyboard.down(process.platform === 'darwin' ? 'Alt' : 'Control')
  for (let count = 0; count < 30; count++) await page.keyboard.down('Backspace')
  await page.keyboard.up('Backspace')
  await page.keyboard.up(process.platform === 'darwin' ? 'Alt' : 'Control')
  await expect(composer).toHaveText('')
  await expect(page.getByText('Ask Codex...', { exact: true })).toBeVisible()
})

test('message lists hide the placeholder and Shift+Enter continues or exits the list', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message Codex' })
  const placeholder = page.getByText('Ask Codex...', { exact: true })
  for (const [marker, tag] of [
    ['- ', 'ul'],
    ['1. ', 'ol']
  ]) {
    await composer.press('ControlOrMeta+a')
    await composer.press('Backspace')
    await expect(placeholder).toBeVisible()
    await composer.pressSequentially(marker)
    await expect(composer.locator(`${tag} > li`)).toHaveCount(1)
    await expect(placeholder).toBeHidden()
    await composer.press('Shift+Enter')
    await expect(composer.locator(tag)).toHaveCount(0)
    await expect(placeholder).toBeVisible()
    await composer.pressSequentially(marker)
    await composer.pressSequentially('First item')
    await composer.press('Shift+Enter')
    await expect(composer.locator(`${tag} > li`)).toHaveCount(2)
    await composer.pressSequentially('Second item')
    await composer.press('Shift+Enter')
    await expect(composer.locator(`${tag} > li`)).toHaveCount(3)
    await composer.press('Shift+Enter')
    await expect(composer.locator(`${tag} > li`)).toHaveCount(2)
    await composer.pressSequentially('Outside the list')
    await expect(composer.locator(':scope > p').first()).toHaveText('Outside the list')
    await composer.press('Shift+Enter')
    await expect(composer.locator(':scope > p').first().locator('br')).toHaveCount(2)
  }
})

test('chat composer stays at the panel bottom while messages scroll and the terminal opens', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const main = page.getByRole('main')
  const composer = page.getByRole('region', { name: 'Message composer', exact: true })
  const messages = page.getByRole('region', { name: 'Conversation messages', exact: true })
  const expectAtBottom = async (): Promise<void> => {
    const mainBox = (await main.boundingBox())!
    const composerBox = (await composer.boundingBox())!
    expect(Math.abs(mainBox.y + mainBox.height - composerBox.y - composerBox.height)).toBeLessThan(
      2
    )
    await expect(page.getByRole('combobox', { name: 'Model Target' })).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeInViewport({
      ratio: 1
    })
  }
  await expectAtBottom()
  const input = page.getByRole('textbox', { name: 'Message Codex' })
  await input.fill('A long conversation line.\n'.repeat(80))
  await expectAtBottom()
  await input.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
  expect(await messages.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
    true
  )
  await messages.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expectAtBottom()
  await messages.evaluate((element) => {
    element.scrollTop = 0
  })
  await expectAtBottom()
  await page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)' }).click()
  await expectAtBottom()
  const composerBox = (await composer.boundingBox())!
  const terminalBox = (await page.getByRole('region', { name: 'Terminal panel' }).boundingBox())!
  expect(composerBox.y + composerBox.height).toBeLessThan(terminalBox.y)
  await messages.evaluate((element) => {
    element.scrollTop = 160
  })
  await expect(page.getByRole('button', { name: 'Scroll to latest message' })).toBeVisible()
  await expect.poll(() => messages.evaluate((element) => element.scrollTop)).toBe(160)
  await app!.close()
  await launchApp()
  await expect(page.getByText('Retained response')).toBeVisible()
  await expect
    .poll(() =>
      page
        .getByRole('region', { name: 'Conversation messages', exact: true })
        .evaluate((element) => element.scrollTop)
    )
    .toBe(160)
})

test('file drag overlays only the composer input without shifting controls or reaching the editor', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('region', { name: 'Message composer', exact: true })
  const input = page.getByRole('textbox', { name: 'Message Codex' })
  const model = page.getByRole('combobox', { name: 'Model Target' })
  const worktree = page.getByRole('combobox', { name: 'Worktree' })
  await expect(worktree).not.toHaveValue('')
  await input.fill('Keep this draft in place.')
  await input.evaluate((element) => {
    element.setAttribute('data-file-drag-events', '0')
    for (const type of ['dragover', 'drop'])
      element.addEventListener(type, () => {
        element.setAttribute(
          'data-file-drag-events',
          String(Number(element.getAttribute('data-file-drag-events')) + 1)
        )
      })
  })
  const boxes = await Promise.all(
    [composer, input, model, worktree].map((element) => element.boundingBox())
  )
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['A dropped note'], 'drag-note.txt', { type: 'text/plain' }))
    return data
  })
  await input.dispatchEvent('dragenter', { dataTransfer: transfer })
  await input.dispatchEvent('dragover', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Drop to attach' })).toHaveText(
    'Drop to attach'
  )
  const overlayBox = await page
    .getByRole('status')
    .filter({ hasText: 'Drop to attach' })
    .boundingBox()
  const modelBox = await model.boundingBox()
  const worktreeBox = await worktree.boundingBox()
  if (!overlayBox || !modelBox || !worktreeBox) throw new Error('Missing composer bounds')
  expect(overlayBox.y + overlayBox.height).toBeLessThanOrEqual(modelBox.y)
  expect(overlayBox.y + overlayBox.height).toBeLessThanOrEqual(worktreeBox.y)
  await expect(input).toHaveCSS('pointer-events', 'none')
  expect(
    await Promise.all([composer, input, model, worktree].map((element) => element.boundingBox()))
  ).toEqual(boxes)
  await expect(input).toHaveText('Keep this draft in place.')
  await expect(input).toHaveAttribute('data-file-drag-events', '0')
  await model.dispatchEvent('dragenter', { dataTransfer: transfer })
  await input.dispatchEvent('dragleave', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toBeVisible()
  await model.dispatchEvent('dragleave', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toHaveCount(0)
  await expect(input).toHaveCSS('pointer-events', 'auto')
  await worktree.dispatchEvent('dragenter', { dataTransfer: transfer })
  await worktree.dispatchEvent('drop', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toHaveCount(0)
  await expect(page.getByText('drag-note.txt', { exact: true })).toBeVisible()
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  await expect(input).toHaveText('Keep this draft in place.')
  await transfer.dispose()
})

test('model changes retain attachments and enforce capabilities in the UI and backend', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.locator('input[type="file"]').setInputFiles({
    name: 'diagram.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
      'base64'
    )
  })
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await expect(send).toBeEnabled()
  const picker = page.getByRole('combobox', { name: 'Model Target' })
  await picker.click()
  await page.getByRole('option', { name: /Text Only/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'does not support images' })).toBeVisible()
  await expect(send).toBeDisabled()
  await expect(page.getByText('diagram.png', { exact: true })).toBeVisible()
  const rejected = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    const project = state.ok ? state.projects[0] : undefined
    if (!project) throw new Error('Missing test project')
    return window.api.conversations.request({
      action: 'send',
      projectId: project.id,
      target: { providerId: 'codex', modelId: 'text-model', effort: null },
      prompt: 'Inspect image',
      attachments: [{ name: 'diagram.png', mimeType: 'image/png', data: 'YQ==' }]
    })
  })
  expect(rejected).toMatchObject({
    ok: false,
    error: expect.stringContaining('does not support images')
  })
  await picker.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  await expect(page.getByText('diagram.png', { exact: true })).toBeVisible()
  await expect(send).toBeEnabled()
})

test('providers without image or filesystem capabilities disable attachments and reject file drops', async () => {
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify(
        request.url === '/v1/models'
          ? { data: [{ id: 'no-files' }] }
          : {
              models: [
                {
                  key: 'no-files',
                  display_name: 'No Attachments',
                  type: 'llm',
                  capabilities: { vision: false, trained_for_tool_use: false }
                }
              ]
            }
      )
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing fixture port')
  try {
    await page.evaluate(
      async ({ port, executable }) => {
        await window.api.providers.request({
          action: 'configure',
          id: 'lmstudio',
          config: { enabled: true, executable, home: '', port, model: '', effort: '' }
        })
        await window.api.providers.request({ action: 'refresh', id: 'lmstudio' })
      },
      { port: address.port, executable: process.execPath }
    )
    await createProject()
    await page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'E2E project', exact: true })
      .click()
    await restoreProjectConversation(page)
    await page.getByRole('combobox', { name: 'Model Target' }).click()
    await page.getByRole('option', { name: /No Attachments/ }).click()
    await expect(page.getByRole('button', { name: 'Attach files' })).toBeDisabled()
    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer()
      data.items.add(new File(['Test file'], 'note.txt', { type: 'text/plain' }))
      return data
    })
    const input = page.getByRole('textbox', { name: 'Message Codex' })
    await input.dispatchEvent('dragenter', { dataTransfer: transfer })
    await expect(page.getByText('Attachments unavailable for this model')).toBeVisible()
    await input.dispatchEvent('drop', { dataTransfer: transfer })
    await expect(page.getByRole('alert')).toContainText('filesystem tools')
    await transfer.dispose()
    const rejected = await page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error('Missing project')
      return window.api.conversations.request({
        action: 'send',
        projectId: state.projects[0].id,
        target: { providerId: 'lmstudio', modelId: 'no-files', effort: null },
        prompt: 'Inspect file',
        attachments: [{ name: 'note.txt', mimeType: 'text/plain', data: 'YQ==' }]
      })
    })
    expect(rejected).toMatchObject({
      ok: false,
      error: expect.stringContaining('filesystem tools')
    })
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('app attachment limits apply without provider limits and accepted files survive restart', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.locator('input[type="file"]').setInputFiles(
    Array.from({ length: 9 }, (_, index) => ({
      name: `note-${index}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('A note')
    }))
  )
  await expect(page.getByText('Attach at most 8 files.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove note-0.txt' })).toHaveCount(0)
  const rejected = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error('Missing project')
    return window.api.conversations.request({
      action: 'send',
      projectId: state.projects[0].id,
      prompt: 'Inspect files',
      attachments: Array.from({ length: 9 }, (_, index) => ({
        name: `note-${index}.txt`,
        mimeType: 'text/plain',
        data: 'YQ=='
      }))
    })
  })
  expect(rejected).toMatchObject({
    ok: false,
    error: expect.stringContaining('Invalid Conversation request.')
  })
  await page.locator('input[type="file"]').setInputFiles(
    Array.from({ length: 8 }, (_, index) => ({
      name: `note-${index}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('A note')
    }))
  )
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
  await expect(page.getByText('Ready to send', { exact: true })).toHaveCount(8)
  const grid = page.locator('[data-attachment-grid]')
  const originalWidth = await grid.evaluate((element) => {
    const container = element.parentElement!
    const previous = container.style.width
    container.style.width = '1040px'
    return previous
  })
  await expect
    .poll(() =>
      grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)
    )
    .toBe(4)
  const cardRows = await grid
    .locator(':scope > *')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top))
  expect(new Set(cardRows).size).toBe(2)
  await grid.evaluate((element) => {
    element.parentElement!.style.width = '680px'
  })
  await expect
    .poll(() =>
      grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)
    )
    .toBe(2)
  await grid.evaluate((element, width) => {
    element.parentElement!.style.width = width
  }, originalWidth)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Remove note-0.txt' })).toHaveCount(0)
  await app!.close()
  await launchApp()
  const restored = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error('Missing project')
    const listed = await window.api.conversations.request({
      action: 'list',
      projectId: state.projects[0].id
    })
    if (!listed.ok) throw new Error(listed.error)
    const conversation = listed.conversations[0]
    if (!conversation) throw new Error('Missing conversation')
    return window.api.conversations.request({
      action: 'readAttachment',
      conversationId: conversation.id,
      turnId: conversation.turns[0].id,
      index: 7
    })
  })
  expect(restored).toMatchObject({
    ok: true,
    attachment: { name: 'note-7.txt', data: Buffer.from('A note').toString('base64') }
  })
})

test('slash skills stay visible while typing a hyphenated name', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message Codex' })
  await composer.focus()
  const option = page.getByRole('option', { name: /\$ask-matt/ })
  for (const character of '/ask-matt') {
    await composer.pressSequentially(character)
    await expect(option).toBeVisible()
    await expect(option).toBeInViewport({ ratio: 1 })
    await expect(composer).toBeFocused()
  }
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="ask-matt"]')).toHaveText('$ask-matt · repo')
})

test('model harness collapse preferences survive an application restart', async () => {
  await createProject()
  const openModels = async (): Promise<void> => {
    await page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'E2E project', exact: true })
      .click()
    await restoreProjectConversation(page)
    await page.getByRole('combobox', { name: 'Model Target' }).click()
  }
  await openModels()
  const header = (): ReturnType<Page['getByRole']> =>
    page.getByRole('button', { name: 'Codex', exact: true })
  await expect(header()).toHaveAttribute('aria-expanded', 'true')
  await header().click()
  await expect(header()).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('option', { name: /Fake Model/ })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Search models' }).press('Escape')
  await page.getByRole('combobox', { name: 'Model Target' }).click()
  await expect(header()).toHaveAttribute('aria-expanded', 'false')
  await app!.close()
  await launchApp()
  await openModels()
  await expect(header()).toHaveAttribute('aria-expanded', 'false')
  await header().focus()
  await page.keyboard.press('Enter')
  await expect(header()).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('option', { name: /Fake Model/ })).toBeVisible()
  await app!.close()
  await launchApp()
  await openModels()
  await expect(header()).toHaveAttribute('aria-expanded', 'true')
})

test('Conversation renders safe GFM, activity, and a visible attachment preview', async () => {
  await app?.close()
  app = undefined
  const projectId = randomUUID()
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  const attachmentDirectory = join(userData, 'attachments', conversationId, turnId)
  await mkdir(attachmentDirectory, { recursive: true })
  await writeFile(join(attachmentDirectory, '0'), 'name,note\nAda,hello')
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      ideas: [],
      projects: [
        {
          id: projectId,
          name: 'Markdown project',
          description: '',
          color: 'var(--color-foreground)',
          repositoryLocation: process.cwd()
        }
      ],
      workItems: [],
      conversations: [
        {
          id: conversationId,
          projectId,
          title: 'Safe output',
          titleIsCustom: false,
          turns: [
            {
              id: turnId,
              messages: [
                { id: randomUUID(), role: 'user', content: 'Show Markdown', createdAt: now },
                {
                  id: randomUUID(),
                  role: 'assistant',
                  content:
                    '# Level one\n\n## Level two\n\n### Level three\n\n#### Level four\n\n##### Level five\n\n###### Level six\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n\n[safe](https://example.com) [unsafe](javascript:alert(1)) [path](src/main.ts)\n\nInline <strong>HTML inline content</strong>\n\n<div onclick="alert(1)">HTML block content</div>\n\n<p><custom-tag>HTML custom tag content</custom-tag></p>\n\n<p><a href="javascript:alert(2)">HTML unsafe link</a></p>\n\n<script>alert(1)</script>' +
                    '\n\nMore conversation content.\n\n'.repeat(80),
                  createdAt: now
                }
              ],
              activities: [
                {
                  id: randomUUID(),
                  providerItemId: 'command',
                  type: 'command',
                  status: 'completed',
                  title: 'pnpm test',
                  detail: 'passing',
                  createdAt: now,
                  updatedAt: now
                }
              ],
              attachmentNames: ['notes.csv'],
              attachmentMimeTypes: ['text/csv'],
              status: 'completed',
              error: null,
              createdAt: now,
              updatedAt: now
            }
          ],
          selectedTurnId: turnId,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now,
          provider: { threadId: 'thread', turnId: 'turn' }
        }
      ]
    })
  )
  await launchApp()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 1200))

  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'Markdown project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Safe output' }).click()
  await expect(page.getByRole('heading', { name: 'Safe output' })).toBeVisible()
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight))
    .toBeGreaterThan(0)
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(5)
  await messages
    .locator('summary')
    .filter({ hasText: 'Worked for' })
    .evaluate((node) => {
      ;(node.parentElement as HTMLDetailsElement).open = true
    })
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(5)
  await messages
    .locator('summary')
    .filter({ hasText: 'Worked for' })
    .evaluate((node) => {
      ;(node.parentElement as HTMLDetailsElement).open = false
    })
  await messages.hover()
  await page.mouse.wheel(0, -10000)
  await expect(page.getByRole('button', { name: 'Scroll to latest message' })).toBeVisible()
  await page.getByRole('button', { name: 'Scroll to latest message' }).click()
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(5)
  const headings = messages.locator('.assistant-markdown :is(h1, h2, h3, h4, h5, h6)')
  await expect(headings).toHaveText([
    'Level one',
    'Level two',
    'Level three',
    'Level four',
    'Level five',
    'Level six'
  ])
  const sizes = await headings.evaluateAll((elements) =>
    elements.map((element) => parseFloat(getComputedStyle(element).fontSize))
  )
  expect(sizes.every((size, index) => index === 0 || size < sizes[index - 1])).toBe(true)
  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeChecked()
  await expect(page.getByRole('link', { name: 'safe' })).toHaveAttribute(
    'href',
    'https://example.com'
  )
  await expect(page.locator('.assistant-markdown a')).toHaveCount(1)
  await expect(page.getByText(/unsafe path/)).toBeVisible()
  await expect(page.locator('.assistant-markdown script')).toHaveCount(0)
  await expect(messages.getByText('HTML block content', { exact: true })).toBeVisible()
  await expect(messages.locator('strong')).toHaveText('HTML inline content')
  await expect(messages.getByText('Inline HTML inline content', { exact: true })).toBeVisible()
  await expect(messages.getByText('HTML custom tag content', { exact: true })).toBeVisible()
  await expect(messages.getByText('HTML unsafe link', { exact: true })).toBeVisible()
  await expect(messages.locator('[onclick]')).toHaveCount(0)
  await expect(page.getByText('alert(1)')).toHaveCount(0)
  await page.getByRole('heading', { name: 'Level one', exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'markdown-headings-html.png')
  })

  await expect(page.getByText('passing')).not.toBeVisible()
  await page.locator('summary').filter({ hasText: 'Worked for' }).click()
  await expect(page.getByText('pnpm test')).toBeVisible()
  await expect(page.getByText('passing')).not.toBeVisible()
  const conversationWidth = await page
    .getByRole('main')
    .locator(':scope > div')
    .first()
    .evaluate((element) => element.clientWidth)
  await page.getByRole('button', { name: 'notes.csv' }).click()
  const supportingPanel = page.getByRole('complementary', { name: 'Supporting panel' })
  await expect(supportingPanel).toContainText('notes.csv')
  await expect(supportingPanel.getByRole('cell', { name: 'Ada' })).toBeVisible()
  await expect(
    supportingPanel.getByRole('tab', { name: 'notes.csv', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  await supportingPanel.getByRole('button', { name: 'Close preview' }).click()
  await supportingPanel.getByRole('tab', { name: 'Files', exact: true }).click()
  await supportingPanel.getByRole('button', { name: 'notes.csv', exact: true }).click()
  await expect(supportingPanel.getByRole('cell', { name: 'Ada' })).toBeVisible()
  await supportingPanel.getByRole('tab', { name: 'Changes', exact: true }).click()
  await supportingPanel.getByText('Changes by turn', { exact: true }).click()
  await expect(supportingPanel.getByText('No recorded changes yet.', { exact: true })).toBeVisible()
  await supportingPanel.getByRole('tab', { name: 'Task context', exact: true }).click()
  await expect(supportingPanel).toContainText('Markdown project')
  await expect(
    supportingPanel.getByRole('button', { name: 'Open Work Item', exact: true })
  ).toHaveCount(0)
  expect(
    await page
      .getByRole('main')
      .locator(':scope > div')
      .first()
      .evaluate((element) => element.clientWidth)
  ).toBe(conversationWidth)
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'Markdown project', exact: true })
    .last()
    .click()
  await expect(supportingPanel.getByRole('tab', { name: 'Files', exact: true })).toHaveCount(0)
  await expect(supportingPanel.getByRole('tab', { name: 'Turn 1 diff', exact: true })).toHaveCount(
    0
  )
})

test('right sidebar tabs can be reordered without changing the active panel', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900))
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  const tabs = right.getByRole('tab')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  const changes = right.getByRole('tab', { name: 'Changes', exact: true })
  const task = right.getByRole('tab', { name: 'Task context', exact: true })
  const resize = await page.getByRole('separator', { name: 'Resize right side bar' }).boundingBox()
  if (!resize) throw new Error('Sidebar resize handle must be visible')
  await page.mouse.move(resize.x + resize.width / 2, resize.y + 80)
  await page.mouse.down()
  await page.mouse.move(resize.x - 200, resize.y + 80)
  await page.mouse.up()
  const target = await task.boundingBox()
  if (!target) throw new Error('Task tab must be visible')
  await changes.dragTo(task, { targetPosition: { x: target.width - 2, y: 12 } })
  await expect(tabs).toHaveText(['Files', 'Task context', 'Changes'])
  await expect(right.getByRole('tab', { name: 'Files', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(right.getByRole('button', { name: 'package.json', exact: true })).toBeVisible()
  await changes.focus()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(tabs).toHaveText(['Files', 'Changes', 'Task context'])
  await page.getByRole('button', { name: 'Hide right side bar (Ctrl+Alt+B)' }).click()
  await page.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await expect(tabs).toHaveText(['Files', 'Changes', 'Task context'])
  await changes.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close tabs to the right', exact: true }).click()
  await expect(tabs).toHaveText(['Files', 'Changes'])
})

test('adding an open supporting tab selects it without creating duplicates', async () => {
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  for (const title of ['Changes', 'Files', 'Task context', 'Browser', 'Browser']) {
    await right.getByRole('button', { name: 'Add supporting tab' }).click()
    await page.getByRole('menuitem', { name: title, exact: true }).click()
    const tab = right.getByRole('tab', { name: title, exact: true })
    await expect(tab).toHaveCount(1)
    await expect(tab).toHaveAttribute('aria-selected', 'true')
  }
  await expect(right.getByRole('tab')).toHaveText(['Changes', 'Files', 'Task context', 'Browser'])
  await right.getByRole('button', { name: 'Close Changes', exact: true }).click()
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Changes', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toHaveCount(1)
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
})

test('workspace folders expand inline and start collapsed', async () => {
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  const src = right.getByRole('button', { name: 'src', exact: true })
  const renderer = right.getByRole('button', { name: 'renderer', exact: true })
  await expect(src).toHaveAttribute('aria-expanded', 'false')
  await expect(renderer).toHaveCount(0)
  await src.click()
  await expect(src).toHaveAttribute('aria-expanded', 'true')
  await expect(renderer).toHaveAttribute('aria-expanded', 'false')
  await expect(right.getByRole('button', { name: 'package.json', exact: true })).toBeVisible()
  await src.click()
  await expect(renderer).toHaveCount(0)
  const refresh = right.getByRole('button', { name: 'Refresh files', exact: true })
  await expect(refresh).toHaveText('')
  await refresh.click()
  await expect(src).toHaveAttribute('aria-expanded', 'false')
})

test('middle click closes active and inactive right sidebar tabs', async () => {
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await restoreProjectConversation(page)
  const changes = right.getByRole('tab', { name: 'Changes', exact: true })
  const files = right.getByRole('tab', { name: 'Files', exact: true })
  await changes.click()
  await files.click({ button: 'middle' })
  await expect(files).toHaveCount(0)
  await expect(changes).toHaveAttribute('aria-selected', 'true')
  await changes.click({ button: 'middle' })
  await expect(changes).toHaveCount(0)
  await right.getByRole('tab', { name: 'Task context', exact: true }).click({ button: 'middle' })
  await expect(right.getByRole('tab')).toHaveCount(0)
  await expect(right.getByRole('button', { name: 'Add supporting tab' })).toBeVisible()
})

test('closing right sidebar tabs keeps the workspace mounted', async () => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await createProject()
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'E2E project', exact: true })
    .last()
    .click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('button', { name: 'Close Overview', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Overview', exact: true })).toHaveCount(0)
  await expect(right.getByRole('button', { name: 'Add supporting tab' })).toBeVisible()
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  await restoreProjectConversation(page)
  for (const title of ['Files', 'Changes', 'Task context']) {
    await right.getByRole('tab', { name: title, exact: true }).click()
    if (title === 'Files')
      await expect(right.getByRole('button', { name: 'package.json', exact: true })).toBeVisible()
    if (title === 'Changes') {
      await right.getByText('Changes by turn', { exact: true }).click()
      await expect(right.getByText('No recorded changes yet.', { exact: true })).toBeVisible()
    }
    if (title === 'Task context')
      await expect(right.getByRole('button', { name: 'Open Work Item', exact: true })).toHaveCount(
        0
      )
    await right.getByRole('button', { name: `Close ${title}`, exact: true }).click()
    await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  }
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Changes', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toBeVisible()
  await right.getByRole('tab', { name: 'Changes', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close all tabs', exact: true }).click()
  await expect(right.getByRole('tab')).toHaveCount(0)
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'package.json', exact: true }).click()
  await page.getByRole('button', { name: 'Hide right side bar (Ctrl+Alt+B)' }).click()
  await page.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await right.getByRole('button', { name: 'Close preview', exact: true }).click()
  await right.getByRole('tab', { name: 'Files', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  expect(errors).toEqual([])
})

test('right sidebar switches from task conversation changes to Kanban overview', async () => {
  await app?.close()
  app = undefined
  const projectId = randomUUID()
  const workItemId = randomUUID()
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      ideas: [],
      projects: [
        {
          id: projectId,
          name: 'Sidebar project',
          description: '',
          color: 'var(--color-foreground)',
          repositoryLocation: process.cwd()
        }
      ],
      workItems: [
        {
          id: workItemId,
          projectId,
          name: 'Review item',
          description: '',
          assistanceMode: false,
          ordering: 0,
          timeline: [
            createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created' }),
            createWorkItemTimelineEntry({
              type: 'moved_to_review',
              description: 'Ready for review'
            })
          ]
        }
      ],
      conversations: [
        {
          id: conversationId,
          projectId,
          workItemId,
          title: 'Task conversation',
          titleIsCustom: true,
          turns: [
            {
              id: turnId,
              messages: [
                { id: randomUUID(), role: 'user', content: 'Change the file', createdAt: now }
              ],
              activities: [],
              status: 'completed',
              error: null,
              createdAt: now,
              updatedAt: now,
              diff: 'diff --git a/example.txt b/example.txt\n--- a/example.txt\n+++ b/example.txt\n@@ -1 +1 @@\n-before\n+after\n'
            }
          ],
          selectedTurnId: turnId,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now,
          provider: { threadId: 'thread', turnId: 'turn' }
        }
      ]
    })
  )
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Task conversation' }).click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await right.getByText('Changes by turn', { exact: true }).click()
  await right.getByRole('button', { name: 'Open changes from turn 1' }).click()
  await expect(right.getByText('after', { exact: true })).toBeVisible()
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await right.getByRole('button', { name: 'Open changes from turn 1' }).click()
  await expect(right.getByRole('tab', { name: 'Turn 1 diff', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await right.getByRole('tab', { name: 'Task context', exact: true }).click()
  await expect(right).toContainText('Review item')
  await expect(right).toContainText('review')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'package.json', exact: true }).click()
  await expect(right.getByRole('tabpanel')).toContainText('"name": "cubit"')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'AGENTS.md', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'package.json', exact: true })).toHaveCount(1)
  await expect(right.getByRole('tab', { name: 'AGENTS.md', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await right.getByRole('tab', { name: 'package.json', exact: true }).click()
  await expect(right.getByRole('tabpanel')).toContainText('"name": "cubit"')
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await expect(page.getByRole('menuitem', { name: /Terminal/ })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Agents', exact: true }).click()
  await expect(right.getByText('No agent activity yet.')).toBeVisible()
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Browser', exact: true }).click()
  const browserServer = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<h1>Sidebar browser fixture</h1>')
  })
  browserServer.listen(0, '127.0.0.1')
  await once(browserServer, 'listening')
  const address = browserServer.address()
  if (!address || typeof address === 'string') throw new Error('Browser fixture has no address.')
  const browserUrl = `http://127.0.0.1:${address.port}`
  try {
    await right.getByRole('textbox', { name: 'Browser address' }).fill(browserUrl)
    await right.getByRole('button', { name: 'Go', exact: true }).click()
    await expect
      .poll(async () =>
        app!.evaluate(async ({ webContents }, url) => {
          const guest = webContents
            .getAllWebContents()
            .find(
              (contents) => contents.getType() === 'webview' && contents.getURL().startsWith(url)
            )
          if (!guest) return null
          return guest.executeJavaScript(
            '({ text: document.body.innerText, api: typeof window.api, process: typeof process })'
          )
        }, browserUrl)
      )
      .toEqual({ text: 'Sidebar browser fixture', api: 'undefined', process: 'undefined' })
    await right.getByRole('textbox', { name: 'Browser address' }).fill('file:///C:/Windows/win.ini')
    await right.getByRole('button', { name: 'Go', exact: true }).click()
    await expect(right.getByRole('alert')).toHaveText('Enter an HTTP or HTTPS address.')
  } finally {
    browserServer.closeAllConnections()
    await new Promise<void>((resolve) => browserServer.close(() => resolve()))
  }
  await right.getByRole('tab', { name: 'Agents', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close tabs to the right', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Browser', exact: true })).toHaveCount(0)
  await expect(right.getByRole('tab', { name: 'package.json', exact: true })).toHaveCount(1)
  await page.screenshot({ path: test.info().outputPath('chat-sidebar.png') })
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'Sidebar project', exact: true })
    .last()
    .click()
  await expect(right.getByRole('tab', { name: 'Task context', exact: true })).toHaveCount(0)
  await expect(right.getByRole('tab', { name: 'Turn 1 diff', exact: true })).toHaveCount(0)
  await expect(right.getByLabel('Review Work Items')).toHaveText('1')
  await page.screenshot({ path: test.info().outputPath('kanban-sidebar.png') })
})

test('a Project creates a Conversation and reopens its tab from the sidebar', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)

  const target = page.getByRole('combobox', { name: 'Model Target' })
  await target.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Retained route history')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(tabs.getByRole('tab')).toHaveCount(2)
  await expect(tabs.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCSS(
    'font-style',
    'normal'
  )

  await page.reload()
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Retained route history' }).click()
  await expect(page.getByRole('heading', { name: 'Retained route history' })).toBeVisible()
  await expect(page.locator('p').getByText('Retained route history', { exact: true })).toBeVisible()
  await expect(page.getByText('Retained response')).toBeVisible()
  const editor = page.getByRole('textbox', { name: 'Message Codex' })
  await editor.fill('Draft retained while arranging tabs')
  const originalTab = tabs.getByRole('tab', { name: 'Retained route history', exact: true })
  const originalId = await originalTab.getAttribute('id')
  if (!originalId) throw new Error('Missing original tab')
  await page
    .locator('[data-sidebar-row]')
    .filter({ hasText: 'Retained route history' })
    .dragTo(originalTab, { targetPosition: { x: 5, y: 10 } })
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(1)
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveCount(
    3
  )
  await expect(editor).toBeEmpty()
  const copy = page.getByRole('tab', { name: 'Retained route history', exact: true }).first()
  const copiedPane = page.getByRole('tabpanel', { name: 'Retained route history', exact: true })
  const paneBox = await copiedPane.boundingBox()
  if (!paneBox) throw new Error('Missing conversation pane')
  await copy.dragTo(copiedPane, { targetPosition: { x: paneBox.width - 5, y: paneBox.height / 2 } })
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(page.getByText('Retained response')).toHaveCount(2)
  await expect(
    page
      .locator(`[id="panel-${originalId.slice(4)}"]`)
      .getByRole('textbox', { name: 'Message Codex' })
  ).toContainText('Draft retained while arranging tabs')
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCount(
    2
  )
  await expect(page.getByText('Retained response')).toHaveCount(2)
  await page
    .getByRole('button', { name: 'Close Retained route history', exact: true })
    .last()
    .click()
  await expect(page.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCount(
    1
  )
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toContainText(
    'Draft retained while arranging tabs'
  )
  const remainingPane = page.getByRole('tabpanel', { name: 'Retained route history', exact: true })
  const remainingBox = await remainingPane.boundingBox()
  if (!remainingBox) throw new Error('Missing remaining conversation pane')
  await page.keyboard.down('Control')
  try {
    await page
      .getByRole('tab', { name: 'Retained route history', exact: true })
      .dragTo(remainingPane, {
        targetPosition: { x: remainingBox.width - 5, y: remainingBox.height / 2 }
      })
  } finally {
    await page.keyboard.up('Control')
  }
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: 'Retained route history', exact: true })).toHaveCount(
    2
  )
  const secondPane = page
    .getByRole('tabpanel', { name: 'Retained route history', exact: true })
    .last()
  await expect(secondPane.getByRole('textbox', { name: 'Message Codex' })).toBeEmpty()
  await secondPane
    .getByRole('textbox', { name: 'Message Codex' })
    .fill('Shared conversation update')
  await secondPane.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(
    page.locator('p').getByText('Shared conversation update', { exact: true })
  ).toHaveCount(2)
})

test('workspace tabs replace previews, deduplicate entities and support keyboard and middle-click closing', async () => {
  await createProject()
  const project = page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await project.click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCSS(
    'font-style',
    'italic'
  )
  await page.getByRole('button', { name: 'Inbox', exact: true }).click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await expect(strip.getByRole('tab', { name: 'Inbox' })).toBeVisible()
  await project.dblclick()
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).not.toHaveClass(
    /italic/
  )
  await expect(strip.getByRole('tab')).toHaveCount(1)
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Space')
  await expect(strip.getByRole('tab')).toHaveCount(2)
  await project.focus()
  await project.press('ArrowUp')
  await expect(strip.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true')
  await project.press('Enter')
  await expect(strip.getByRole('tab')).toHaveCount(2)
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(strip.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(strip.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await strip.getByRole('tab', { name: 'Inbox' }).click({ button: 'middle' })
  await expect(strip.getByRole('tab')).toHaveCount(1)
  const before = await page.getByRole('region', { name: 'Projects', exact: true }).boundingBox()
  await page.keyboard.press('Control+F4')
  await expect(strip).not.toBeVisible()
  expect(await page.getByRole('region', { name: 'Projects', exact: true }).boundingBox()).toEqual(
    before
  )
  await app!.close()
  await launchApp()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).not.toBeVisible()
})

test('work item tabs protect invalid unsaved edits with save, discard and cancel', async () => {
  await createWorkItem('Original item')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await name.fill('')
  await page.keyboard.press('Control+w')
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(name).toHaveValue('')
  await page.getByRole('button', { name: 'Close Original item', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('name is required')
  await expect(strip.getByRole('tab', { name: 'Original item', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click()
  await page.getByRole('button', { name: 'Expand E2E project', exact: true }).click()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: /Original item/ })
    .press('Enter')
  await expect(name).toHaveValue('Original item')
  await name.fill('Saved item')
  await name.blur()
  await expect(strip.getByRole('tab', { name: 'Saved item', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close Saved item', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

test('sidebar drops open tabs in an empty workspace and tab dragging reorders them', async () => {
  await createProject()
  const project = page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await project.dragTo(page.getByLabel('Workspace editors'), { targetPosition: { x: 100, y: 150 } })
  await expect(strip.getByRole('tab')).toHaveText(['E2E project'])
  await expect(strip.getByRole('tab')).not.toHaveClass(/italic/)
  await page.getByRole('button', { name: 'Inbox', exact: true }).dragTo(strip)
  await expect(strip.getByRole('tab')).toHaveText(['E2E project', 'Inbox'])
  const projectTab = strip.getByRole('tab', { name: 'E2E project', exact: true })
  const tabBox = await projectTab.locator('..').boundingBox()
  if (!tabBox) throw new Error('Missing project tab')
  const dragData = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.setData('application/x-cubit-tab', JSON.stringify({ tabId: 'preview' }))
    transfer.effectAllowed = 'copyMove'
    return transfer
  })
  await projectTab.dispatchEvent('dragover', {
    dataTransfer: dragData,
    clientX: tabBox.x + 2,
    clientY: tabBox.y + 10
  })
  const preview = strip.locator('[data-tab-drop-preview]')
  await expect(preview).toBeVisible()
  const previewBox = await preview.boundingBox()
  expect(previewBox?.width).toBeCloseTo(tabBox.width, 0)
  expect(previewBox?.height).toBeGreaterThan(30)
  expect(previewBox?.x).toBeCloseTo(tabBox.x, 0)
  await projectTab.dispatchEvent('dragover', {
    dataTransfer: dragData,
    clientX: tabBox.x + tabBox.width - 2,
    clientY: tabBox.y + 10
  })
  await expect
    .poll(async () => (await preview.boundingBox())?.x)
    .toBeCloseTo(tabBox.x + tabBox.width, 0)
  await page.evaluate(() => window.dispatchEvent(new Event('dragend')))
  await expect(preview).toHaveCount(0)
  await dragData.dispose()
  await strip
    .getByRole('tab', { name: 'Inbox' })
    .dragTo(strip.getByRole('tab', { name: 'E2E project', exact: true }), {
      targetPosition: { x: 2, y: 10 }
    })
  await expect(strip.getByRole('tab')).toHaveText(['Inbox', 'E2E project'])
  await app!.close()
  await launchApp()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'Inbox',
    'E2E project'
  ])
})

test('dragging creates equal nested splits, retains mounted drafts, resizes and restores groups', async () => {
  await createWorkItem('Split item')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Draft across splits')
  await name.evaluate((element) => {
    Object.assign(window, { retainedTabInput: element })
  })
  await page
    .getByRole('button', { name: 'Inbox', exact: true })
    .dragTo(page.getByRole('tablist', { name: 'Workspace tabs' }))
  const inboxPane = page.getByRole('tabpanel', { name: 'Inbox' })
  const inboxBox = await inboxPane.boundingBox()
  if (!inboxBox) throw new Error('Missing inbox pane')
  await page
    .getByRole('tab', { name: /Split item|Draft across splits/ })
    .dragTo(inboxPane, { targetPosition: { x: inboxBox.width - 8, y: inboxBox.height / 2 } })
  const groups = page.getByRole('region', { name: 'Editor group', exact: true })
  await expect(groups).toHaveCount(2)
  const first = await groups.nth(0).boundingBox()
  const second = await groups.nth(1).boundingBox()
  expect(first?.width).toBeCloseTo(second?.width ?? 0, 0)
  await expect(inboxPane).toBeVisible()
  await expect(name).toHaveValue('Draft across splits')
  expect(
    await name.evaluate(
      (element) => element === (window as Window & { retainedTabInput?: Element }).retainedTabInput
    )
  ).toBe(true)
  const workPane = page.getByRole('tabpanel', { name: /Split item|Draft across splits/ })
  const box = await workPane.boundingBox()
  if (!box) throw new Error('Missing work item pane')
  await page
    .getByRole('tab', { name: 'Inbox', exact: true })
    .dragTo(workPane, { targetPosition: { x: box.width / 2, y: box.height - 8 } })
  await expect(groups).toHaveCount(3)
  const handles = page.getByRole('separator', { name: 'Resize editor groups' })
  await expect(handles).toHaveCount(2)
  await handles.nth(0).press('ArrowRight')
  await expect(handles.nth(0)).toHaveAttribute('aria-valuenow', '55')
  await app!.close()
  await launchApp()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(3)
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Draft across splits'
  )
  await expect(
    page.getByRole('separator', { name: 'Resize editor groups' }).nth(0)
  ).toHaveAttribute('aria-valuenow', '55')
  await page
    .getByRole('tab', { name: 'Inbox', exact: true })
    .dragTo(page.getByRole('tablist', { name: 'Workspace tabs' }).nth(0))
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await page.getByRole('tab', { name: /Split item|Draft across splits/ }).click()
  await page.keyboard.press('Control+F4')
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(1)
})

async function activateArrangeAction(name: string, groupIndex = 0): Promise<void> {
  await page.getByRole('button', { name: 'Arrange tabs' }).nth(groupIndex).press('Enter')
  const menu = page.getByRole('menu')
  // Mantine moves focus asynchronously after opening the menu.
  await expect.poll(() => menu.evaluate((node) => node.contains(document.activeElement))).toBe(true)
  const action = menu.getByRole('menuitem', { name, exact: true })
  await action.focus()
  await expect(action).toBeFocused()
  await page.keyboard.press('Enter')
}

test('arrange controls reorder, split and move tabs using the keyboard', async () => {
  await createProject()
  const project = page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
  await project.press('Enter')
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  await activateArrangeAction('Move tab left')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'Inbox',
    'E2E project'
  ])
  await activateArrangeAction('Split below')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveCount(2)
  await activateArrangeAction('Move to group 1', 1)
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(1)
})

test('tab context controls pin tabs, preserve them on bulk close, reopen, and protect dirty views', async () => {
  await createWorkItem('Menu item')
  const project = page.getByRole('tab', { name: 'E2E project', exact: true })
  await project.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Pin Tab', exact: true }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(project.locator('..').locator('[aria-label="Pinned tab"]')).toBeVisible()
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  await page.getByRole('tab', { name: 'Inbox', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close Others', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'E2E project',
    'Inbox'
  ])
  await page.keyboard.press('Control+Shift+t')
  await expect(page.getByRole('tab', { name: 'Menu item', exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('')
  await page.getByRole('tab', { name: 'Menu item', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close All', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveCount(
    3
  )
  await page.getByRole('tab', { name: 'Menu item', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close All', exact: true }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'E2E project'
  ])
})

test('Idea sidebar follows the focused inner editor and survives joining', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 950))
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Split discovery')
  await page
    .getByRole('textbox', { name: 'Objective', exact: true })
    .fill('Keep each editor context')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
  await page.evaluate(async () => {
    const state = await window.api.ideas.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const reply = await window.api.ideas.request({
      action: 'draft',
      ideaId: state.ideas[0].id,
      baseRevisionId: null,
      content: {
        problem: 'Inspect both editors',
        intendedBehavior: 'Read a specification in either view',
        constraints: '',
        nonGoals: '',
        decisionIds: [],
        sources: [],
        requirements: [
          {
            id: crypto.randomUUID(),
            text: 'Keep each editor independent',
            acceptanceCriteria: ['Each view opens its own document'],
            sources: []
          }
        ]
      }
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  const tab = page.getByRole('tab', { name: 'Split discovery', exact: true })
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split Editor in Group', exact: true }).click()
  const panes = page
    .getByLabel('Workspace editors', { exact: true })
    .locator('[role="tabpanel"]:visible')
  await expect(panes).toHaveCount(2)
  const primary = panes.first()
  const inner = panes.last()
  await inner.getByRole('heading', { name: 'Split discovery', exact: true }).click()
  await openIdeaSpecification()
  await expect(inner.getByRole('button', { name: 'Back to discussion', exact: true })).toBeVisible()
  await expect(
    primary.getByRole('button', { name: 'Back to discussion', exact: true })
  ).toHaveCount(0)
  await primary.getByRole('heading', { name: 'Split discovery', exact: true }).click()
  await openIdeaSpecification()
  await expect(
    primary.getByRole('button', { name: 'Back to discussion', exact: true })
  ).toBeVisible()
  await inner.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await expect(panes).toHaveCount(1)
  await primary.getByRole('button', { name: 'Back to discussion', exact: true }).click()
  await openIdeaSpecification()
  await expect(
    primary.getByRole('button', { name: 'Back to discussion', exact: true })
  ).toBeVisible()
})

test('split commands copy sole tabs, layouts preserve mounted drafts, and inner splits guard joining', async () => {
  await createWorkItem('Inner item')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Primary draft')
  const item = page.getByRole('tab', { name: /Inner item|Primary draft/ })
  await item.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split Editor in Group', exact: true }).click()
  const names = page.getByRole('textbox', { name: 'Name', exact: true })
  await expect(names).toHaveCount(2)
  await names.last().fill('')
  await item.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.reload()
  await expect(names.first()).toHaveValue('Primary draft')
  await expect(names.last()).toHaveValue('')
  await item.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split Right', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: /Inner item|Primary draft/ })).toHaveCount(2)
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).last().click()
  await page.getByRole('menuitem', { name: 'Maximize Group', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(1)
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Restore Group Sizes', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Editor group', exact: true })).toHaveCount(2)
  await expect(names.first()).toHaveValue('Primary draft')
  await page
    .getByRole('tab', { name: /Inner item|Primary draft/ })
    .first()
    .click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join Editor in Group', exact: true }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(names.first()).toHaveValue('Primary draft')
  await expect(names).toHaveCount(2)
})

test('locked groups route navigation elsewhere and layout presets retain empty destinations', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .press('Enter')
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Lock Group', exact: true }).click()
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).first().getByRole('tab')
  ).toHaveText(['E2E project'])
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).last().getByRole('tab')
  ).toHaveText(['Inbox'])
  await page.getByRole('button', { name: 'Arrange tabs', exact: true }).last().click()
  await page.getByRole('menuitem', { name: 'Grid (2 × 2)', exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(4)
  await page.reload()
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(4)
  await expect(page.locator('[aria-label="Locked group"]')).toHaveCount(1)
})

test('multi-selection drags tabs together, group handles move whole groups, and hovering activates a tab', async () => {
  await createWorkItem('Multi item')
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  const project = page.getByRole('tab', { name: 'E2E project', exact: true })
  await project.click()
  await page.getByRole('tab', { name: 'Multi item', exact: true }).click({ modifiers: ['Shift'] })
  const pane = page.getByRole('tabpanel', { name: 'Multi item', exact: true })
  const box = await pane.boundingBox()
  if (!box) throw new Error('Missing work item pane')
  await project.dragTo(pane, { targetPosition: { x: box.width - 5, y: box.height / 2 } })
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).last().getByRole('tab')
  ).toHaveText(['E2E project', 'Multi item'])
  await page
    .getByRole('button', { name: 'Drag editor group' })
    .last()
    .dragTo(page.getByRole('tablist', { name: 'Workspace tabs' }).first())
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(1)
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.setData('application/x-cubit-tab', JSON.stringify({ tabId: 'hover' }))
    return transfer
  })
  await page
    .getByRole('tab', { name: 'Inbox', exact: true })
    .dispatchEvent('dragover', { dataTransfer: data })
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.evaluate(() => window.dispatchEvent(new Event('dragend')))
  await data.dispose()
})

test('floating windows move drafts, share project changes, restore sessions and protect closing', async () => {
  await createWorkItem('Floating item')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Floating draft')
  await page.getByRole('tab', { name: 'Floating item', exact: true }).click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const floating = await opened
  await floating.waitForLoadState('domcontentloaded')
  await expect(floating.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Floating draft'
  )
  await expect(page.getByRole('tab', { name: 'Floating item', exact: true })).toHaveCount(0)
  await floating.getByRole('textbox', { name: 'Name', exact: true }).focus()
  await floating.getByRole('textbox', { name: 'Name', exact: true }).blur()
  await expect(page.getByText('Floating draft', { exact: true }).first()).toBeVisible()
  await floating.getByRole('tab', { name: 'Floating draft', exact: true }).click()
  await floating.getByRole('textbox', { name: 'Name', exact: true }).fill('Restored floating draft')
  await app!.close()
  await launchApp()
  await expect.poll(() => app!.windows().length).toBe(2)
  const restored = app!.windows().find((window) => window.url().includes('#workspace='))!
  await expect(restored.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Restored floating draft'
  )
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.webContents.getURL().includes('#workspace='))!
      .close()
  )
  await expect(restored.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await restored.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(app!.windows().length).toBe(2)
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.webContents.getURL().includes('#workspace='))!
      .close()
  )
  const sessionId = new URL(restored.url()).hash.slice('#workspace='.length)
  await restored.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect.poll(() => app!.windows().length).toBe(1)
  const savedName = await page.evaluate(async (id) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('workspace', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const request = database.transaction('session').objectStore('session').get(id)
        request.onsuccess = () =>
          resolve(
            request.result.tabs.find((tab) => tab.content.kind === 'workItem')?.values[
              'work-item-name'
            ]
          )
        request.onerror = () => reject(request.error)
      })
    } finally {
      database.close()
    }
  }, sessionId)
  expect(savedName).toBe('Floating draft')
})

test('floating transfers wait for attachments before moving the conversation draft', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Keep the pending attachment')
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob): void {
      Object.assign(window, { finishAttachmentRead: () => read.call(this, blob) })
    }
  })
  await page.locator('input[type=file]').setInputFiles({
    name: 'pending.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Do not lose this attachment')
  })
  await expect(page.getByText('pending.txt', { exact: true })).toBeVisible()
  const tab = page.getByRole('tab', { name: /New conversation/ })
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Wait for attachments to finish reading')
  expect(app!.windows()).toHaveLength(1)
  await expect(tab).toBeVisible()
  await page.evaluate(() => {
    ;(window as unknown as { finishAttachmentRead: () => void }).finishAttachmentRead()
  })
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  await tab.click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const floating = await opened
  await expect(floating.getByText('pending.txt', { exact: true })).toBeVisible()
  await expect(floating.getByRole('textbox', { name: 'Message Codex' })).toContainText(
    'Keep the pending attachment'
  )
  await expect(tab).toHaveCount(0)
})

test('workspace keyboard controls reorder, split, focus groups, maximize, pin and reopen views', async () => {
  await createProject()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .press('Enter')
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  await expect(page.getByRole('tab', { name: 'Inbox', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Control+PageUp')
  await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('Control+Shift+PageDown')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab')).toHaveText([
    'Inbox',
    'E2E project'
  ])
  await page.keyboard.press('Control+Backslash')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCount(2)
  await page.keyboard.press('Control+Alt+ArrowLeft')
  await expect(page.getByRole('region', { name: 'Editor group', exact: true }).first()).toHaveClass(
    /ring-1/
  )
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('Control+ArrowRight')
  await expect(
    page.getByRole('tablist', { name: 'Workspace tabs' }).first().getByRole('tab')
  ).toHaveText(['Inbox'])
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('m')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(1)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('m')
  await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toHaveCount(2)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('Shift+Enter')
  await expect(page.locator('[aria-label="Pinned tab"]')).toHaveCount(1)
  await page.keyboard.press('Control+w')
  await page.keyboard.press('Control+Shift+t')
  await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCount(2)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('Control+Shift+Backslash')
  await expect(page.getByRole('tabpanel', { name: 'E2E project', exact: true })).toHaveCount(2)
  await page.keyboard.press('Control+Shift+k')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[id$="-inner"][role="tabpanel"]')).toBeFocused()
})

test('workspace restores tab order, selection, work item drafts, scroll and panel preferences', async () => {
  await createWorkItem('Restore item')
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await strip.getByRole('tab', { name: /Restore item|Retained draft/ }).dblclick()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Retained draft')
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  await description.fill(Array.from({ length: 35 }, (_, index) => `Draft line ${index}`).join('\n'))
  const pane = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('region', { name: 'Work item details', exact: true }) })
  await pane.evaluate((element) => {
    element.scrollTop = 180
  })
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBeGreaterThan(100)
  const scroll = await pane.evaluate((element) => element.scrollTop)
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Expand E2E project', exact: true }).click()
  const resize = page.getByRole('separator', { name: 'Resize left side bar' })
  await resize.press('ArrowRight')
  const width = await resize.getAttribute('aria-valuenow')
  await page.keyboard.press('Control+Alt+b')
  await expect(
    page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)', exact: true })
  ).toBeDisabled()
  await strip.getByRole('tab', { name: /Restore item|Retained draft/ }).click()
  await page.keyboard.press('Control+j')
  await expect(page.getByRole('region', { name: 'Terminal panel' })).toBeVisible()
  await app!.close()
  await launchApp()
  const restoredStrip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(restoredStrip.getByRole('tab')).toHaveText([
    'E2E project',
    'Retained draft',
    'Inbox'
  ])
  await expect(
    restoredStrip.getByRole('tab', { name: /Restore item|Retained draft/ })
  ).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Retained draft'
  )
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toContainText(
    'Draft line 34'
  )
  await expect(page.getByRole('separator', { name: 'Resize left side bar' })).toHaveAttribute(
    'aria-valuenow',
    width!
  )
  await expect(page.getByRole('complementary', { name: 'Supporting panel' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Terminal panel' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Collapse E2E project', exact: true })
  ).toBeVisible()
  const restoredPane = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('region', { name: 'Work item details', exact: true }) })
  await expect.poll(() => restoredPane.evaluate((element) => element.scrollTop)).toBe(scroll)
})

test('conversation drafts and attachments survive restart and offer discard without sending on Save', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message Codex' })
  await message.fill('Keep this draft')
  await page.locator('input[type=file]').setInputFiles({
    name: 'draft.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('retained attachment')
  })
  await expect(page.getByText('draft.txt', { exact: true })).toBeVisible()
  await app!.close()
  await launchApp()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toContainText(
    'Keep this draft'
  )
  await expect(page.getByText('draft.txt', { exact: true })).toBeVisible()
  const strip = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(strip.getByRole('tab')).toHaveCount(2)
  await expect(strip.getByRole('tab', { name: /New conversation/ })).toHaveCSS(
    'font-style',
    'italic'
  )
  await page.getByRole('button', { name: 'Inbox', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toContainText(
    'Keep this draft'
  )
  await page
    .getByRole('button', { name: 'Close New conversation · E2E project', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(strip.getByRole('tab')).toHaveCount(1)
})

test('restoration removes tabs for deleted entities and preserves the remaining selection', async () => {
  await createWorkItem('Deleted item')
  await page
    .getByRole('tablist', { name: 'Workspace tabs' })
    .getByRole('tab', { name: 'Deleted item', exact: true })
    .dblclick()
  await page.getByRole('button', { name: 'Inbox', exact: true }).press('Enter')
  await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const item = state.workItems.find(({ name }) => name === 'Deleted item')!
    const reply = await window.api.projects.request({
      action: 'deleteWorkItem',
      workItemId: item.id
    })
    if (!reply.ok) throw new Error(reply.error)
  })
  await app!.close()
  await launchApp()
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(tabs.getByRole('tab')).toHaveText(['E2E project', 'Inbox'])
  await expect(tabs.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true')
})

test('main-view navigation promotes the source preview before opening or focusing its destination', async () => {
  await createWorkItem('Navigation source')
  const tabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await expect(tabs.getByRole('tab')).toHaveText(['E2E project', 'Navigation source'])
  await expect(tabs.getByRole('tab', { name: 'E2E project', exact: true })).toHaveCSS(
    'font-style',
    'normal'
  )
  await expect(tabs.getByRole('tab', { name: /Navigation source|Keep this draft/ })).toHaveCSS(
    'font-style',
    'italic'
  )
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Keep this draft')
  await page
    .getByRole('region', { name: 'Work item details', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await expect(tabs.getByRole('tab', { name: /Navigation source|Keep this draft/ })).toHaveCSS(
    'font-style',
    'normal'
  )
  await expect(tabs.getByRole('tab', { name: 'E2E project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toHaveCount(0)
  await tabs.getByRole('tab', { name: /Navigation source|Keep this draft/ }).click()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Keep this draft'
  )
  await tabs.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await expect(tabs.getByRole('tab')).toHaveCount(3)
  await expect(tabs.getByRole('tab', { name: 'Edit E2E project', exact: true })).toHaveCSS(
    'font-style',
    'italic'
  )
})

test('supporting tabs retain context and provide scrollbar-free overflow navigation', async () => {
  await createProject()
  const navigation = page.getByRole('complementary', { name: 'Main navigation' })
  await navigation.getByRole('button', { name: 'E2E project', exact: true }).last().click()
  await restoreProjectConversation(page)
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await page.getByRole('menuitem', { name: 'Browser', exact: true }).click()
  const strip = right.getByRole('tablist', { name: 'Right sidebar tabs' })
  await expect(strip).toHaveCSS('scrollbar-width', 'none')
  await expect(right.getByRole('button', { name: 'Scroll tabs left' })).toBeEnabled()
  const previousScroll = await strip.evaluate((element) => element.scrollLeft)
  await right.getByRole('button', { name: 'Scroll tabs left' }).click()
  await expect
    .poll(() => strip.evaluate((element) => element.scrollLeft))
    .toBeLessThan(previousScroll)
  await right.getByRole('button', { name: 'Scroll tabs right' }).click()
  await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
  await strip.hover()
  await page.mouse.wheel(0, -1000)
  await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBe(0)
  const mainTabs = page.getByRole('tablist', { name: 'Workspace tabs' })
  await mainTabs.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await expect(right.getByRole('tab')).toHaveText(['Overview'])
  await mainTabs.getByRole('tab', { name: /New conversation/ }).click()
  await expect(right.getByRole('tab', { name: 'Browser', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(right.getByRole('tab')).toHaveCount(4)
  await right.getByRole('tab', { name: 'Changes', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect
    .poll(() => right.getByRole('tablist').evaluate((element) => element.scrollLeft))
    .toBe(0)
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
  const create = await page
    .getByRole('button', { name: 'New Work Item', exact: true })
    .boundingBox()
  const before = (await planning.boundingBox())!
  const neighbor = (await running.boundingBox())!
  const board = (await page.locator('.kanban-columns').boundingBox())!
  const done = (await page.getByRole('region', { name: 'Done column', exact: true }).boundingBox())!
  expect(done.x + done.width).toBeCloseTo(board.x + board.width, 0)
  expect(create!.y + create!.height).toBeLessThanOrEqual(before.y)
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
  expect((await planning.boundingBox())!.height).toBeLessThan(50)
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'kanban-narrow-collapsed.png')
  })
  await planning.getByRole('button', { name: 'Expand Planning column' }).click()
  await expect(planning.getByRole('button', { name: 'Collapse Planning column' })).toBeVisible()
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
      error: null,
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

test('project editor saves GitHub settings on blur, resets the target and disconnects beside the repository', async () => {
  await createAndOpenProject()
  await app!.evaluate(({ ipcMain }) => {
    let binding: {
      accountId: number
      repositoryId: number
      owner: string
      repository: string
      remote: string
      baseBranch: string
    } | null = null
    let rejectSave = true
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request) => {
      if (request.action === 'project')
        return {
          ok: true,
          binding,
          remotes: [{ name: 'origin', owner: 'octocat', repository: 'repo' }]
        }
      if (request.action === 'repository')
        return { ok: true, defaultBranch: 'main', branches: ['main', 'release'] }
      if (request.action === 'bind') {
        if (rejectSave) {
          rejectSave = false
          return { ok: false, error: 'Cannot save repository. Retry.' }
        }
        binding = {
          accountId: 1,
          repositoryId: 5,
          owner: 'octocat',
          repository: 'repo',
          remote: request.remote,
          baseBranch: request.baseBranch
        }
        return { ok: true, binding }
      }
      if (request.action === 'unbind') {
        binding = null
        return { ok: true }
      }
      return { ok: false, error: 'Unexpected account request' }
    })
  })
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('GitHub')
  await openProjectSection('Agent instructions')
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const github = details.getByRole('region', { name: 'Project GitHub connection', exact: true })
  const repository = github.getByRole('combobox', { name: 'Repository', exact: true })
  const target = github.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const saved = async (): Promise<string | null> =>
    page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      const reply = await window.api.integrations.github.request({
        action: 'project',
        projectId: state.projects[0].id
      })
      return reply.ok ? (reply.binding?.baseBranch ?? null) : null
    })
  await expect(github.getByRole('button', { name: 'Save settings', exact: true })).toHaveCount(0)
  await expect(github.getByText('Account', { exact: true })).toHaveCount(0)
  await repository.click()
  await page.getByRole('option', { name: /octocat\/repo/ }).click()
  await expect(target).toHaveValue('main')
  await target.click()
  await page.getByRole('option', { name: 'release', exact: true }).click()
  expect(await saved()).toBeNull()
  await name.focus()
  await expect(github.getByRole('alert')).toHaveText('Cannot save repository. Retry.')
  await expect(target).toHaveValue('release')
  await target.focus()
  await name.focus()
  await expect.poll(saved).toBe('release')
  await github
    .getByRole('button', { name: 'Reset Pull request target branch to default', exact: true })
    .click()
  await name.focus()
  await expect.poll(saved).toBe('main')
  await expect(github.getByText('Repository default: main', { exact: true })).toBeVisible()
  await github.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'project-editor-github.png'),
    fullPage: true
  })
  await github.getByRole('button', { name: 'Disconnect repository', exact: true }).click()
  await expect.poll(saved).toBeNull()
  await expect(repository).toHaveValue('')
  await name.focus()
  await expect(
    github.getByRole('button', { name: 'Disconnect repository', exact: true })
  ).toBeDisabled()
  const instructions = details.getByRole('textbox', {
    name: 'Commit message instructions',
    exact: true
  })
  await instructions.fill('Use a short summary')
  await name.focus()
  await details
    .getByRole('button', { name: 'Reset Commit message instructions to default', exact: true })
    .click()
  await expect(instructions).toHaveValue('')
  await page.mouse.move(0, 0)
  await instructions.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('tooltip', { name: /Overrides the repository/ })).toContainText(
    'Leave empty to use the repository instructions'
  )
})

test('project editor opens a tab, autosaves fields and checks, and protects invalid drafts', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  const persisted = async (): Promise<Project> =>
    page.evaluate(async () => {
      const reply = await window.api.projects.request({ action: 'state' })
      if (!reply.ok) throw new Error(reply.error)
      return reply.projects[0]
    })
  await expect(page.getByRole('tab', { name: 'Edit E2E project', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Edit Project' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Work item timeline' })).toHaveCount(0)
  await name.fill('  Updated project  ')
  await description.focus()
  await expect.poll(async () => (await persisted()).name).toBe('Updated project')
  await expect(name).toHaveValue('Updated project')
  await description.fill('Project description')
  await name.focus()
  await expect.poll(async () => (await persisted()).description).toContain('Project description')
  await openProjectSection('Agent instructions')
  await details.getByRole('button', { name: 'New check', exact: true }).click()
  const checkModal = page.getByRole('dialog', { name: 'New check', exact: true })
  await checkModal.getByRole('textbox', { name: 'Name', exact: true }).fill('  Typecheck  ')
  await checkModal
    .getByRole('textbox', { name: 'Command / script', exact: true })
    .fill('  pnpm typecheck  ')
  await checkModal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await persisted()).checks[0]?.name).toBe('Typecheck')
  await expect.poll(async () => (await persisted()).checks[0]?.script).toBe('pnpm typecheck')
  await details.getByRole('button', { name: 'Edit Typecheck', exact: true }).click()
  const checkEditor = page.getByRole('dialog', { name: 'Edit check', exact: true })
  await checkEditor.getByRole('textbox', { name: 'Name', exact: true }).fill('Unwanted edit')
  await checkEditor.getByRole('button', { name: 'Cancel', exact: true }).click()
  const discardCheck = page.getByRole('dialog', { name: 'Discard unsaved changes?', exact: true })
  await discardCheck.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(checkEditor.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Unwanted edit'
  )
  await checkEditor.getByRole('button', { name: 'Cancel', exact: true }).click()
  await discardCheck.getByRole('button', { name: 'Discard', exact: true }).click()
  expect((await persisted()).checks[0].name).toBe('Typecheck')
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'project-editor.png') })
  await name.fill('')
  await description.focus()
  await expect(details.getByRole('alert')).toHaveText('Project name is required')
  await page.getByRole('button', { name: 'Close Edit Updated project', exact: true }).click()
  const unsaved = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await expect(unsaved).toBeVisible()
  await unsaved.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(name).toHaveValue('')
  expect((await persisted()).name).toBe('Updated project')
  await name.fill('Updated project')
  await name.blur()
  await expect(details.getByRole('alert')).toHaveCount(0)
  await details.getByRole('button', { name: 'Delete Typecheck' }).click()
  await name.focus()
  await expect.poll(async () => (await persisted()).checks.length).toBe(0)
  await details.getByRole('button', { name: 'Delete Project', exact: true }).click()
  const deletion = page.getByRole('dialog', { name: 'Delete Project', exact: true })
  await expect(deletion).toContainText('all associated work items and runs')
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).click()
  await details.getByRole('button', { name: 'Updated project', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Updated project', exact: true })).toBeVisible()
})

test('planning proposals, estimate details and saved versions share the conversation sidebar', async () => {
  test.setTimeout(45000)
  const repository = join(userData, 'repository')
  await mkdir(repository)
  execFileSync('git', ['init', '--initial-branch=main', repository])
  execFileSync('git', ['config', 'user.name', 'E2E'], { cwd: repository })
  execFileSync('git', ['config', 'user.email', 'e2e@example.com'], { cwd: repository })
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Initial commit'], { cwd: repository })
  await createWorkItem('Planning sidebar', repository)
  await expectTabIcon('E2E project')
  await expectTabIcon('Planning sidebar')
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].assistanceMode
    })
    .toBe(true)
  const bound = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return window.api.conversations.request({
      action: 'bindWorkItem',
      workItemId: state.workItems[0].id
    })
  })
  if (!bound.ok) throw new Error(bound.error)
  expect(bound.ok).toBe(true)
  await app!.close()
  app = undefined
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const workItem = document.workItems[0]
  const conversation = document.conversations[0]
  const target = { providerId: 'codex', modelId: 'fake-model', effort: 'low' } as const
  const estimate = {
    difficulty: 'easy',
    rationale: 'Scoped repository change.',
    modelCategory: 'balanced',
    reasoningEffort: 'low',
    uncertainty: 'low',
    missingContext: 'Ask about layout.',
    executionLimits: { wallClockMinutes: 30 }
  } as const
  const requestedAt = new Date(Date.now() - 2000).toISOString()
  const now = new Date().toISOString()
  const content = implementationPlanSections
    .map(
      (heading) =>
        `## ${heading}\n\n${heading === 'Implementation steps' ? '1. Implement and verify the scoped change.\n'.repeat(40) : `Concrete ${heading} details.`}`
    )
    .join('\n\n')
  workItem.timeline.push(
    createWorkItemTimelineEntry(
      {
        type: 'planning_requested',
        description: 'Planning requested.',
        payload: { estimateTarget: target, planningTarget: target }
      },
      requestedAt
    ),
    createWorkItemTimelineEntry({
      type: 'planning_started',
      description: 'Planning started.',
      payload: estimate
    }),
    createWorkItemTimelineEntry({
      type: 'implementation_plan_accepted',
      description: 'Previous plan accepted.',
      payload: { content: content + '\nPrevious version.', proposalId: randomUUID(), version: 1 }
    })
  )
  const turnId = randomUUID()
  conversation.turns = [
    {
      id: turnId,
      messages: [
        { id: randomUUID(), role: 'user', content: 'Refine this plan.', createdAt: now },
        {
          id: randomUUID(),
          role: 'assistant',
          content: 'Implementation plan created.',
          createdAt: now
        }
      ],
      activities: [],
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      runId: null,
      implementationPlan: content
    }
  ]
  conversation.selectedTurnId = turnId
  conversation.turns.push({
    id: randomUUID(),
    messages: [{ id: randomUUID(), role: 'user', content: 'Refine this plan.', createdAt: now }],
    activities: [],
    status: 'interrupted',
    error: 'Conversation Turn interrupted by application restart.',
    createdAt: now,
    updatedAt: now,
    runId: null
  })
  conversation.status = 'interrupted'
  conversation.target = target
  document.projects[0].checks = [
    {
      id: randomUUID(),
      name: 'Review output',
      script: `node -e "console.log('review-check-output')"`
    },
    {
      id: randomUUID(),
      name: 'Review failure',
      script: `node -e "console.error('review-check-error'); process.exit(1)"`
    }
  ]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Planning sidebar' }).click()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
  await expectTabIcon('Planning sidebar')
  const retry = page.getByRole('button', { name: 'Retry planning', exact: true })
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  const estimateWidget = page.getByRole('region', { name: 'Difficulty estimate', exact: true })
  const messageViewport = page.getByRole('region', { name: 'Conversation messages', exact: true })
  const main = page.getByRole('main')
  const messagesHeight = await messageViewport.evaluate((element) => element.clientHeight)
  const mainHeight = await main.evaluate((element) => element.clientHeight)
  expect(messagesHeight).toBeGreaterThan(mainHeight * 0.4)
  await expect(estimateWidget.getByText('Difficulty', { exact: true })).toBeVisible()
  await expect(estimateWidget.getByText('Scoped repository change.', { exact: true })).toBeHidden()
  await estimateWidget.locator('summary').click()
  await expect(estimateWidget.getByText('Scoped repository change.', { exact: true })).toBeVisible()
  const actions = page.getByRole('group', { name: 'Implementation plan actions', exact: true })
  await expect(actions.getByRole('button')).toHaveCount(2)
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Scope', exact: true })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Open implementation plan', exact: true }).click()
  const supporting = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const viewer = supporting.getByLabel('Implementation plan viewer', { exact: true })
  await expect(viewer.getByText('Proposal', { exact: true })).toBeVisible()
  const regenerated = `${content}\n\nRegenerated implementation details.`
  const sent = await page.evaluate(
    ({ conversationId, content }) =>
      window.api.conversations.request({
        action: 'send',
        conversationId,
        prompt: `PLAN_RESPONSE:${content}`
      }),
    { conversationId: conversation.id, content: regenerated }
  )
  expect(sent.ok).toBe(true)
  await expect(
    viewer.getByText('Regenerated implementation details.', { exact: true })
  ).toBeVisible()
  const listSpacing = await viewer.locator('ol').evaluate((list) => {
    const style = getComputedStyle(list)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    context.font = style.font
    return {
      padding: parseFloat(style.paddingInlineStart),
      markerWidth: context.measureText(`${list.children.length}. `).width
    }
  })
  expect(listSpacing.padding).toBeGreaterThanOrEqual(listSpacing.markerWidth)
  const accept = viewer.getByRole('button', { name: 'Accept implementation plan', exact: true })
  await expect(accept).toBeInViewport()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'planning-proposal.png')
  })
  await accept.click()
  const implementationModal = page.getByRole('dialog', {
    name: 'Start implementation',
    exact: true
  })
  await expect(implementationModal).toBeVisible()
  await implementationModal.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(viewer.getByText('Proposal', { exact: true })).toBeVisible()
  await accept.click()
  await implementationModal
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationModal).toHaveCount(0)
  const implementationTab = page.getByRole('tab', {
    name: 'Planning sidebar - Implementation',
    exact: true
  })
  await expect(implementationTab).toHaveAttribute('aria-selected', 'true')
  await expectTabIcon('Planning sidebar - Implementation')
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await expect(viewer.getByText('Version 2', { exact: true })).toBeVisible()
  await expect(
    viewer.getByRole('button', { name: 'Accept implementation plan', exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Open implementation plan', exact: true })
  ).toHaveCount(0)
  await supporting.getByRole('tab', { name: 'Implementation plans', exact: true }).click()
  const plans = supporting.getByRole('region', { name: 'Implementation plans', exact: true })
  await expect(plans.getByRole('button')).toHaveCount(2)
  await expect(plans.getByRole('button').first()).toContainText('Version 2')
  await expect(plans.getByRole('button').last()).toContainText('Version 1')
  await plans.getByRole('button').last().click()
  await expect(supporting.getByText('Version 1', { exact: true })).toBeVisible()
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(state.ok && state.workItems[0].implementationRuns).toHaveLength(1)
  if (!state.ok) throw new Error(state.error)
  const implementation = await page.evaluate(async (projectId) => {
    const reply = await window.api.conversations.request({ action: 'list', projectId })
    if (!reply.ok) throw new Error(reply.error)
    return reply.conversations?.find(({ purpose }) => purpose === 'implementation')
  }, workItem.projectId)
  expect(implementation).toBeTruthy()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page
    .locator('[data-sidebar-row]')
    .filter({ hasText: 'Planning sidebar - Implementation' })
    .click()
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'View all changes', exact: true })).toBeEnabled()
  const permissions = page.getByRole('combobox', { name: 'Permission level', exact: true })
  await permissions.click()
  await expect(page.getByRole('option', { name: 'Restricted', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Accept implementation', exact: true }).click()
  const reviewModal = page.getByRole('dialog', { name: 'Start review', exact: true })
  await expect(reviewModal).toBeVisible()
  await reviewModal.getByRole('button', { name: 'Accept and review', exact: true }).click()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].implementationRuns.at(-1)?.status
    })
    .toBe('completed')
  await expect(
    page.getByRole('tab', { name: 'Planning sidebar - Review', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Automated checks', exact: false })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Accept and merge locally', exact: true })
  ).toBeEnabled()
  await expect(page.getByRole('combobox', { name: 'Model Target', exact: true })).toBeDisabled()
  await page
    .getByRole('textbox', { name: 'Message Codex' })
    .fill('Continue the review conversation')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const state = await window.api.projects.request({ action: 'state' })
        if (!state.ok) return false
        const reply = await window.api.conversations.request({
          action: 'list',
          projectId: state.projects[0].id
        })
        const review = reply.ok && reply.conversations?.find(({ purpose }) => purpose === 'review')
        return review && review.turns.length === 2 && review.status === 'completed'
      })
    )
    .toBe(true)
  await expect(
    page.getByRole('button', { name: 'Accept and merge locally', exact: true })
  ).toBeEnabled()
  const checksWidget = page.getByRole('button', { name: 'Automated checks', exact: false })
  await expect(checksWidget).toContainText('1 successful')
  await expect(checksWidget).toContainText('1 failed')
  await expect(checksWidget.locator('.mantine-Loader-root')).toHaveCount(0)
  await checksWidget.click()
  await page.getByRole('button', { name: /Review output/ }).click()
  await expect(page.getByText('review-check-output', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Review failure/ }).click()
  await expect(page.getByText('review-check-error', { exact: true })).toBeVisible()
  await checksWidget.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'review-conversation.png')
  })
  const updateReview = async (prompt: string, count: number): Promise<void> => {
    await page.getByRole('textbox', { name: 'Message Codex' }).fill(prompt)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect
      .poll(async () =>
        page.evaluate(async (count) => {
          const state = await window.api.projects.request({ action: 'state' })
          if (!state.ok) return false
          const reply = await window.api.conversations.request({
            action: 'list',
            projectId: state.projects[0].id
          })
          const review =
            reply.ok && reply.conversations?.find(({ purpose }) => purpose === 'review')
          return review && review.turns.length === count && review.status === 'completed'
        }, count)
      )
      .toBe(true)
  }
  await updateReview('No implementation changes remain', 3)
  await page.getByRole('button', { name: 'Review options', exact: true }).click()
  await expect(
    page.getByRole('menuitem', { name: 'Generate implementation changes', exact: true })
  ).toHaveCount(0)
  await page.keyboard.press('Escape')
  await updateReview('Reopen the selected finding', 4)
  await page.getByRole('button', { name: 'Review options', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Generate implementation changes', exact: true }).click()
  const changeModal = page.getByRole('dialog', {
    name: 'Post-review implementation changes',
    exact: true
  })
  const changeDraft = changeModal.getByRole('textbox', {
    name: 'Implementation change prompt',
    exact: true
  })
  await expect(changeDraft).toBeEnabled()
  await expect(changeDraft).toHaveValue('Retained response')
  const beforeChanges = await page.evaluate(
    (id) => window.api.conversations.request({ action: 'read', conversationId: id }),
    implementation!.id
  )
  expect(beforeChanges.ok && beforeChanges.conversation?.turns.length).toBe(1)
  await changeDraft.fill('Post-review selected corrections: address only the selected finding.')
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'review-change-prompt.png')
  })
  await changeModal.getByRole('button', { name: 'Send to implementation', exact: true }).click()
  await expect(changeModal).toHaveCount(0)
  await expect(implementationTab).toHaveAttribute('aria-selected', 'true')
  await expect
    .poll(async () => {
      const reply = await page.evaluate(
        (id) => window.api.conversations.request({ action: 'read', conversationId: id }),
        implementation!.id
      )
      return (
        reply.ok &&
        reply.conversation?.turns.length === 2 &&
        reply.conversation.turns.at(-1)?.status === 'completed' &&
        reply.conversation.turns.at(-1)?.prompt ===
          'Post-review selected corrections: address only the selected finding.'
      )
    })
    .toBe(true)
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  const followUp = await page.evaluate(
    ({ conversationId, content }) =>
      window.api.conversations.request({
        action: 'send',
        conversationId,
        prompt: `PLAN_RESPONSE:${content}\n\nFollow-up changes.`
      }),
    { conversationId: conversation.id, content: regenerated }
  )
  expect(followUp.ok).toBe(true)
  const followUpAccept = page
    .getByRole('group', { name: 'Implementation plan actions', exact: true })
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
  await expect(followUpAccept).toBeEnabled()
  await followUpAccept.click()
  await expect(implementationTab).toHaveAttribute('aria-selected', 'true')
  await expect(implementationTab).toHaveCount(1)
  await expect(implementationModal).toHaveCount(0)
  await expect
    .poll(async () => {
      const reply = await page.evaluate(
        (conversationId) => window.api.conversations.request({ action: 'read', conversationId }),
        implementation!.id
      )
      return reply.ok && reply.conversation?.turns.at(-1)?.status
    })
    .toBe('completed')
})

test('GitHub Issues real-service journey connects upstream, browses and imports reviewed work, and edits native metadata', async () => {
  test.setTimeout(90_000)
  await createWorkItem('Local work beside GitHub Issues')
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
  await installGitHubIssuesJourney(app!, process.cwd())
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
  await expect(details.getByLabel('ClickUp priority', { exact: true })).toHaveCount(0)
  await expect(details.getByLabel('ClickUp due date', { exact: true })).toHaveCount(0)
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

test('method restart appears when planning is blocked by a changed skill', async () => {
  const repository = join(userData, 'method-repository')
  await mkdir(repository)
  execFileSync('git', ['init', '--initial-branch=main', repository])
  await createWorkItem('Method recovery', repository)
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].assistanceMode
    })
    .toBe(true)
  const bound = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return window.api.conversations.request({
      action: 'bindWorkItem',
      workItemId: state.workItems[0].id
    })
  })
  if (!bound.ok) throw new Error(bound.error)
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Method recovery' }).click()
  await expect(page.getByRole('button', { name: 'Restart with current skills' })).toHaveCount(0)
  await app!.close()
  app = undefined
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const target: ConversationModelTarget = {
    providerId: 'codex',
    modelId: 'fake-model',
    effort: 'low'
  }
  document.workItems[0].timeline.push(
    createWorkItemTimelineEntry({
      type: 'planning_requested',
      description: 'Planning requested.',
      payload: { estimateTarget: target, planningTarget: target }
    }),
    createWorkItemTimelineEntry({
      type: 'planning_failed',
      description: 'Planning could not complete.',
      payload: {
        message: 'Selected skill planning changed. Review the method and start a new attempt.',
        methodError: true
      }
    })
  )
  document.conversations[0].target = target
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Method recovery' }).click()
  await expect(page.getByRole('button', { name: 'Restart with current skills' })).toBeVisible()
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'method-restart.png') })
})
