import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
    return reply({ data: [{ model: 'fake-model', displayName: 'Fake Model', inputModalities: ['text', 'image'], supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }], defaultReasoningEffort: 'low' }, { model: 'text-model', displayName: 'Text Only', inputModalities: ['text'], supportedReasoningEfforts: [] }], nextCursor: null })
  if (request.method === 'account/rateLimits/read') return reply({})
  if (request.method === 'skills/list') {
    reviewSkillPath = request.params.cwds[0] + '/review/SKILL.md'
    return reply({ data: [{ cwd: request.params.cwds[0], skills: [
      { name: 'review', description: 'Review this change', path: reviewSkillPath, scope: 'repo', enabled: true },
      { name: 'ask-matt', description: 'Ask Matt about this code', path: request.params.cwds[0] + '/ask-matt/SKILL.md', scope: 'repo', enabled: true },
      { name: 'docs', description: 'Write documentation', path: request.params.cwds[0] + '/docs/SKILL.md', scope: 'repo', enabled: true }
    ], errors: [] }] })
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
          ...(request.params.input.some((item) => item.type === 'text' && item.text.includes('$docs'))
            ? [{ type: 'skill', name: 'docs', path: reviewSkillPath.replace('/review/SKILL.md', '/docs/SKILL.md') }] : []),
          { type: 'text', text: request.params.input.some((item) => item.type === 'text' && item.text.includes('$docs')) ? '$review inspect this $docs' : '$review inspect this' }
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
  for (const name of ['Recent conversations', 'Grouped conversations', 'Inbox']) {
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

  await expect(page.getByRole('heading', { name: 'New Conversation' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message Codex' })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeVisible()
  await expect(send).toBeDisabled()
})

test('Conversation sends with the keyboard', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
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

test('chat skill autocomplete inserts a chip and invokes the skill natively', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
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
  await expect(composer.locator('[data-skill="review"]')).toHaveText('$review')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await composer.fill('/')
  await expect(option).toBeVisible()
  await composer.pressSequentially('rev')
  await expect(option).toBeVisible()
  await expect(page.getByRole('option', { name: /\$docs/ })).toHaveCount(0)
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="review"]')).toHaveText('$review')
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
  await expect(composer.locator('[data-skill="docs"]')).toHaveText('$docs')
  await composer.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
  await expect(composer).toHaveText('')
})

test('chat composer stays at the panel bottom while messages scroll and the terminal opens', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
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
})

test('file drag overlays only the composer input without shifting controls or reaching the editor', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
  const composer = page.getByRole('region', { name: 'Message composer', exact: true })
  const input = page.getByRole('textbox', { name: 'Message Codex' })
  const model = page.getByRole('combobox', { name: 'Model Target' })
  const worktree = page.getByRole('combobox', { name: 'Worktree' })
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
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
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
    await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
    await page.getByRole('button', { name: 'Open Conversation' }).click()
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
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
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
    try {
      await window.api.conversations.request({
        action: 'send',
        projectId: state.projects[0].id,
        prompt: 'Inspect files',
        attachments: Array.from({ length: 9 }, (_, index) => ({
          name: `note-${index}.txt`,
          mimeType: 'text/plain',
          data: 'YQ=='
        }))
      })
      return null
    } catch (error) {
      return String(error)
    }
  })
  expect(rejected).toContain('<=8 items')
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
    const conversation = listed.conversations?.[0]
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
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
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
  await expect(composer.locator('[data-skill="ask-matt"]')).toHaveText('$ask-matt')
})

test('model harness collapse preferences survive an application restart', async () => {
  await createProject()
  const openModels = async (): Promise<void> => {
    await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
    await page.getByRole('button', { name: 'Open Conversation' }).click()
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
                    '| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n\n[safe](https://example.com) [unsafe](javascript:alert(1)) [path](src/main.ts)\n\n<script>alert(1)</script>' +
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

  await page.getByRole('main').getByRole('button', { name: 'Markdown project' }).click()
  await page.getByRole('button', { name: 'Open Conversation' }).click()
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
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Open Conversation', exact: true })
    .click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  const tabs = right.getByRole('tab')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  const changes = right.getByRole('tab', { name: 'Changes', exact: true })
  const task = right.getByRole('tab', { name: 'Task context', exact: true })
  const source = await changes.boundingBox()
  const target = await task.boundingBox()
  if (!source || !target) throw new Error('Sidebar tabs must be visible to drag')
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 })
  await page.mouse.up()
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
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Open Conversation', exact: true })
    .click()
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
    .getByRole('main')
    .getByRole('button', { name: 'Open Conversation', exact: true })
    .click()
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
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  const overview = right.getByRole('tab', { name: 'Overview', exact: true })
  const attention = right.getByRole('tab', { name: 'Attention', exact: true })
  await overview.click()
  await attention.click({ button: 'middle' })
  await expect(attention).toHaveCount(0)
  await expect(overview).toHaveAttribute('aria-selected', 'true')
  await overview.click({ button: 'middle' })
  await expect(right.getByRole('tab')).toHaveCount(0)
  await expect(right.getByRole('button', { name: 'Add supporting tab' })).toBeVisible()
})

test('closing right sidebar tabs keeps the workspace mounted', async () => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'E2E project' }).click()
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('button', { name: 'Close Overview', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'Overview', exact: true })).toHaveCount(0)
  await expect(right.getByRole('tab', { name: 'Attention', exact: true })).toBeVisible()
  await right.getByRole('button', { name: 'Close Attention', exact: true }).click()
  await expect(right.getByRole('button', { name: 'Add supporting tab' })).toBeVisible()
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Open Conversation', exact: true })
    .click()
  for (const title of ['Files', 'Changes', 'Task context']) {
    await right.getByRole('tab', { name: title, exact: true }).click()
    if (title === 'Files')
      await expect(right.getByRole('button', { name: 'package.json', exact: true })).toBeVisible()
    if (title === 'Changes')
      await expect(right.getByText('No recorded changes yet.', { exact: true })).toBeVisible()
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

test('right sidebar switches from task conversation changes to Kanban overview and attention', async () => {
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
  await right.getByRole('button', { name: 'Open changes from turn 1' }).click()
  await expect(right.getByText('+after', { exact: true })).toBeVisible()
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
  await expect(right.getByRole('tabpanel')).toContainText('"name": "ai-agile"')
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'AGENTS.md', exact: true }).click()
  await expect(right.getByRole('tab', { name: 'package.json', exact: true })).toHaveCount(1)
  await expect(right.getByRole('tab', { name: 'AGENTS.md', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await right.getByRole('tab', { name: 'package.json', exact: true }).click()
  await expect(right.getByRole('tabpanel')).toContainText('"name": "ai-agile"')
  await right.getByRole('button', { name: 'Add supporting tab' }).click()
  await expect(page.getByRole('menuitem', { name: /Terminal/ })).toBeDisabled()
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
  await right.getByRole('tab', { name: 'Attention', exact: true }).click()
  await expect(right.getByText('Ready for review', { exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('kanban-sidebar.png') })
  await right.getByRole('button', { name: 'Review item', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Review item')
})

test('top-level Chat creates a Conversation and reopens it from the sidebar', async () => {
  await createProject()
  await page.getByRole('main').getByRole('button', { name: 'Conversations', exact: true }).click()

  const target = page.getByRole('combobox', { name: 'Model Target' })
  await target.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await page.getByRole('textbox', { name: 'Message Codex' }).fill('Retained route history')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })

  await page.reload()
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Retained route history' }).click()
  await expect(page.getByRole('heading', { name: 'Retained route history' })).toBeVisible()
  await expect(page.locator('p').getByText('Retained route history', { exact: true })).toBeVisible()
  await expect(page.getByText('Retained response')).toBeVisible()
})
