import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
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
import type { ProviderConfig } from '../src/shared/providers'
import { createWorkItemTimelineEntry } from '../src/shared/workItemTimeline'

let app: ElectronApplication | undefined
let page: Page
let userData: string

const fakeCodex = String.raw`#!/usr/bin/env node
const readline = require('node:readline')
const lines = readline.createInterface({ input: process.stdin })
const send = (value) => process.stdout.write(JSON.stringify(value) + '\n')
let reviewSkillPath
let runDirectory
let turn = 0
const pendingTurns = new Map()
if (process.argv.some((argument) => argument.startsWith('model_providers.'))) process.exit(2)
lines.on('line', (line) => {
  const request = JSON.parse(line)
  const reply = (result) => send({ id: request.id, result })
  if (request.method === 'initialize') return reply({ userAgent: 'fake-codex/1.0' })
  if (request.method === 'account/read')
    return reply({ account: { type: 'test' }, requiresOpenaiAuth: true })
  if (request.method === 'model/list')
    return reply({ data: [{ model: 'fake-model', displayName: 'Fake Model', supportedReasoningEfforts: [] }], nextCursor: null })
  if (request.method === 'account/rateLimits/read') return reply({})
  if (request.method === 'skills/list') {
    reviewSkillPath = request.params.cwds[0] + '/review/SKILL.md'
    return reply({ data: [{ cwd: request.params.cwds[0], skills: [{ name: 'review', description: 'Review this change', path: reviewSkillPath, scope: 'repo', enabled: true }], errors: [] }] })
  }
  if (request.method === 'thread/start' || request.method === 'thread/resume') {
    runDirectory = request.params.cwd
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
    const implementation = request.params.input.some((item) => item.type === 'text' && item.text.startsWith('Implement the approved Implementation Plan'))
    if (implementation) {
      require('node:fs').writeFileSync(require('node:path').join(runDirectory, 'implemented-' + turn + '.txt'), 'done')
      const git = (args) => require('node:child_process').execFileSync('git', args, { cwd: runDirectory })
      git(['add', '.'])
      git(['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', 'commit', '-m', 'implement'])
    }
    if (request.params.input.some((item) => item.type === 'text' && item.text.startsWith('$review')) &&
        JSON.stringify(request.params.input) !== JSON.stringify([
          { type: 'skill', name: 'review', path: reviewSkillPath },
          { type: 'text', text: '$review inspect this' }
        ])) return send({ id: request.id, error: { code: -1, message: 'wrong skill input' } })
    reply({ turn: { id, status: 'inProgress' } })
    const timers = []
    if (implementation) timers.push(setTimeout(() => send({ method: 'item/completed', params: { threadId: request.params.threadId, turnId: id, item: { type: 'commandExecution', id: 'check-' + turn, command: 'pnpm test', cwd: '.', status: 'completed', commandActions: [], aggregatedOutput: 'pass', exitCode: 0, durationMs: 1 } } }), 300))
    timers.push(setTimeout(() => send({ method: 'item/agentMessage/delta', params: { threadId: request.params.threadId, turnId: id, itemId: 'fake-item-' + turn, delta: 'Retained response' } }), implementation ? 1000 : 500))
    timers.push(setTimeout(() => {
      pendingTurns.delete(id)
      send({ method: 'turn/completed', params: { threadId: request.params.threadId, turn: { id, status: 'completed' } } })
    }, implementation ? 2000 : 700))
    pendingTurns.set(id, timers)
  }
})
`

async function configureFakeCodex(): Promise<void> {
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
    join(userData, 'providers.json'),
    JSON.stringify({
      codex: config(true, executable),
      ollama: config(false),
      lmstudio: { ...config(false), port: 1234 },
      credential: null
    })
  )
}

function launchEnvironment(): NodeJS.ProcessEnv {
  const environment = {
    ...process.env,
    APPDATA: userData,
    LOCALAPPDATA: userData,
    XDG_CONFIG_HOME: userData,
    USERPROFILE: userData
  }
  delete environment.ELECTRON_RUN_AS_NODE
  return environment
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
  page = await app.firstWindow()
}

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), 'ai-agile-e2e-'))
  await configureFakeCodex()
  await launchApp()
})

test.afterEach(async () => {
  await app?.close().catch(() => undefined)
  app = undefined
  await rm(userData, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 })
})

async function openProjectCreation(): Promise<void> {
  await page.getByRole('button', { name: 'New Project' }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('E2E project')
}

async function createWorkItem(prompt: string): Promise<void> {
  await openProjectCreation()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Local repository folder' }).fill(process.cwd())
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'New Work Item' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(prompt)
  await dialog.getByRole('button', { name: 'Create Work Item' }).click()
  await page.getByRole('main').getByText(prompt, { exact: true }).click()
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

test('workbench panels toggle with VS Code shortcuts and resize by dragging', async () => {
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
  await expect(right).toHaveCount(0)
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

test('search shortcut and sidebar control focus the search input', async () => {
  const shortcut = process.platform === 'darwin' ? 'Meta+k' : 'Control+k'
  const sidebarSearch = page.getByRole('textbox', { name: 'Search', exact: true })
  await expect(sidebarSearch).toHaveAttribute(
    'aria-keyshortcuts',
    process.platform === 'darwin' ? 'Meta+K' : 'Control+K'
  )

  await page.keyboard.press(shortcut)
  const searchInput = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
  await expect(searchInput).toBeFocused()
  await page.keyboard.press('Escape')

  await sidebarSearch.click()
  await expect(searchInput).toBeFocused()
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
  await expect(page.getByRole('main').getByRole('button', { name: 'E2E project' })).toBeVisible()
})

test('built Electron app keeps the renderer sandboxed and opens the Work Item timeline', async () => {
  expect(
    await page.evaluate(() => ({
      conversations: typeof window.api.conversations.request,
      ipc: typeof (window as unknown as { electron?: { ipcRenderer?: unknown } }).electron
        ?.ipcRenderer,
      process: typeof (window as unknown as { process?: unknown }).process,
      require: typeof (window as unknown as { require?: unknown }).require,
      agentRuns: typeof window.api.agentRuns.request
    }))
  ).toEqual({
    conversations: 'function',
    ipc: 'undefined',
    process: 'undefined',
    require: 'undefined',
    agentRuns: 'function'
  })

  await createWorkItem('Open the timeline')
  await expect(page.getByRole('heading', { name: 'Edit Work Item' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Edit Work Item' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Timeline' })).toBeVisible()
  await expect(page.getByText('Work Item Created', { exact: true })).toBeVisible()
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect(page.getByRole('combobox', { name: 'Provider', exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Model', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Generate execution proposal' })).toBeDisabled()
  await page.getByRole('button', { name: 'Update Work Item' }).click()
  await page.getByText('Automation', { exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Assisted Work Items' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Execution proposal' })).toBeVisible()
  await expect(page.getByText('No execution proposal has been generated yet.')).toBeVisible()
  await closeAndCheckProcesses()
})

test('built app exposes the Project Conversation without renderer execution authority', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()

  await page.getByRole('button', { name: 'Open Conversation' }).click()

  await expect(page.getByRole('heading', { name: 'E2E project Conversation' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeVisible()
  await expect(send).toHaveCSS('color', 'rgb(184, 184, 192)')
})

test('Conversation inserts and invokes a discovered skill with the keyboard', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
  const target = page.getByRole('combobox', { name: 'Model Target' })
  await target.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()

  const composer = page.getByRole('textbox', { name: 'Message Codex' })
  await composer.fill('$')
  await expect(page.getByRole('listbox', { name: 'Codex skills' })).toContainText('$review')
  await composer.press('Enter')
  await expect(composer).toHaveValue('$review ')
  await composer.fill('$review inspect this')
  await composer.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible()
})

test('Conversation renders safe GFM and keyboard-expandable activity', async () => {
  await app?.close()
  app = undefined
  const projectId = randomUUID()
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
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
                    '| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n\n[safe](https://example.com) [unsafe](javascript:alert(1)) [path](src/main.ts)\n\n<script>alert(1)</script>',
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

  await page.getByRole('main').getByRole('button', { name: 'Markdown project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
  await expect(page.getByRole('heading', { name: 'Markdown project Conversation' })).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Safe output', exact: true }).click()
  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeChecked()
  await expect(page.getByRole('link', { name: 'safe' })).toHaveAttribute(
    'href',
    'https://example.com'
  )
  await expect(page.locator('.assistant-markdown a')).toHaveCount(1)
  await expect(page.getByText(/unsafe path/)).toBeVisible()
  await expect(page.locator('.assistant-markdown script')).toHaveCount(0)
  await expect(page.getByText('alert(1)')).toHaveCount(0)

  const activity = page.getByText('pnpm test')
  await expect(page.getByText('passing')).not.toBeVisible()
  await activity.press('Enter')
  await expect(page.getByText('passing')).toBeVisible()
})

test('top-level Chat locks its Project and reopens the same Conversation from the Project', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'Conversations', exact: true }).click()

  const project = page.getByRole('combobox', { name: 'Project' })
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeDisabled()
  await project.click()
  await page.getByRole('option', { name: 'E2E project' }).click()
  const target = page.getByRole('combobox', { name: 'Model Target' })
  await expect(target).toBeEnabled()
  await target.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()

  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Retained route history')
  await send.click()
  await expect(project).toBeDisabled()
  await expect(page.getByText('Retained response')).toBeVisible()
  await expect(page.getByText('completed', { exact: true })).toBeVisible()

  await page.reload()

  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
  await expect(page.getByRole('combobox', { name: 'Model Target' })).toBeEnabled()
  await expect(page.locator('p').getByText('Retained route history', { exact: true })).toBeVisible()
  await expect(page.getByText('Retained response')).toBeVisible()
  await expect(page.getByText('completed', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Retained route history', exact: true })
  ).toHaveAttribute('data-variant', 'filled')

  await page.getByRole('button', { name: 'View Project Board' }).click()
  await page.getByRole('button', { name: 'Return to My Projects' }).click()
  await page.getByRole('main').getByRole('button', { name: 'Conversations', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Project' })).toBeDisabled()
  await expect(page.locator('p').getByText('Retained route history', { exact: true })).toBeVisible()
  await expect(page.getByText('Retained response')).toBeVisible()
  await expect(page.getByText('completed', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'New Conversation' }).click()
  await expect(target).toBeEnabled()
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Second conversation')
  await send.click()
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Second conversation', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Retained route history', exact: true })
  ).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Delete Second conversation' }).click()
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Delete Retained route history' })
    .click()
  await expect(page.getByRole('combobox', { name: 'Project' })).toBeEnabled()
})

test('Implementation Run controls preserve evidence and close after successful completion', async () => {
  await app?.close()
  app = undefined
  const repository = join(userData, 'repository')
  await mkdir(repository)
  execFileSync('git', ['init'], { cwd: repository })
  await writeFile(join(repository, 'README.md'), 'E2E project')
  execFileSync('git', ['add', '.'], { cwd: repository })
  execFileSync(
    'git',
    ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', 'commit', '-m', 'base'],
    { cwd: repository }
  )
  const projectId = randomUUID()
  const workItemId = randomUUID()
  const conversationId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      projects: [
        {
          id: projectId,
          name: 'E2E project',
          description: '',
          color: 'var(--color-foreground)',
          repositoryLocation: repository
        }
      ],
      workItems: [
        {
          id: workItemId,
          projectId,
          name: 'E2E implementation',
          description: 'Implement the E2E change.',
          assistanceMode: true,
          ordering: 0,
          timeline: [
            createWorkItemTimelineEntry({
              type: 'work_item_created',
              description: 'Work Item created.'
            }),
            createWorkItemTimelineEntry({
              type: 'execution_proposal_ready',
              description: 'Execution Proposal ready.',
              payload: {
                difficulty: 'easy',
                modelCategory: 'balanced',
                reasoningEffort: 'medium',
                rationale: 'Exercise the Implementation Run UI.',
                uncertainty: 'low',
                missingContext: '',
                executionLimits: { wallClockMinutes: 30 }
              }
            }),
            createWorkItemTimelineEntry({
              type: 'implementation_plan_ready',
              description: 'Implementation Plan ready.',
              payload: 'Approved E2E plan.'
            }),
            createWorkItemTimelineEntry({
              type: 'implementation_plan_accepted',
              description: 'Implementation Plan accepted.'
            })
          ],
          promotion: null,
          manualPlanningResult: null,
          workspace: null,
          implementationRuns: []
        }
      ],
      conversations: [
        {
          id: conversationId,
          projectId,
          title: 'E2E implementation',
          titleIsCustom: true,
          turns: [],
          selectedTurnId: null,
          status: 'idle',
          error: null,
          createdAt: now,
          updatedAt: now,
          provider: { threadId: null, turnId: null },
          target: { providerId: 'codex', modelId: 'fake-model', effort: null },
          workItemId
        }
      ]
    })
  )
  await launchApp()

  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByText('Automation', { exact: true }).click()
  await page.getByRole('tab', { name: 'Gate 1' }).click()
  await page.getByRole('button', { name: 'Open Implementation Run' }).click()
  await expect(page.getByText(/Provider: healthy/)).toBeVisible()
  const start = page.getByRole('button', { name: 'Start Implementation Run' })
  await expect(start).toBeEnabled()

  await start.click()
  await expect(page.getByRole('button', { name: 'Cancel Run' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel Run' }).click()
  await expect(start).toBeEnabled()

  await start.click()
  await expect(page.getByText('pnpm test')).toBeVisible()
  await page.getByRole('button', { name: 'Pause Run' }).click()
  await page.getByRole('button', { name: 'Resume Run' }).click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(page.getByText('Show injected prompt')).toHaveCount(3)
  await expect(page.getByText('Approved E2E plan.', { exact: false }).first()).not.toBeVisible()
  await expect(page.getByText(/Implementation Run [a-z]+_[a-z]+/).first()).toBeVisible()
  await expect(page.getByText(/Work Item E2E implementation/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Finish Run' }).click()

  await expect(page.getByText('Implementation results')).toBeVisible()
  await expect(page.getByLabel('Git diff')).toBeVisible()
  await expect(
    page.getByText('Changed files: implemented-1.txt, implemented-2.txt', { exact: true })
  ).toBeVisible()
  await expect(start).toHaveCount(0)
  await expect(
    page.getByRole('alert').filter({ hasText: 'Implementation is complete.' })
  ).toBeVisible()
  const implementation = await page.evaluate(async () => {
    const reply = await window.api.projects.request({ action: 'state' })
    return reply.ok
      ? {
          runIds: reply.workItems[0].implementationRuns.map(({ id }) => id),
          workspace: reply.workItems[0].workspace
        }
      : { runIds: [], workspace: null }
  })
  expect(implementation.workspace).not.toBeNull()
  for (const runId of implementation.runIds)
    await expect(page.getByText(runId, { exact: false })).toHaveCount(0)
})
