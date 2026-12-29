import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { TrustedIpc } from '../../../src/main/TrustedIpc'
import { PERSISTENCE_SCHEMA_VERSION } from '../../../src/main/persistence/schemas'
import { writeFileAtomically } from '../../../src/main/persistence/writeFileAtomically'
import {
  MAIN_WINDOW_ID,
  type WorkbenchWindowRequest,
  type WorkbenchWindowSummary
} from '../../../src/shared/workbenchWindows'

interface FakeRect {
  x: number
  y: number
  width: number
  height: number
}

let mockDisplays: Array<{ workArea: FakeRect }> = []
const mockDisplayListeners = new Map<string, Set<(...args: unknown[]) => void>>()

function emitDisplayEvent(event: string): void {
  mockDisplayListeners.get(event)?.forEach((listener) => listener())
}

jest.mock('electron', () => ({
  screen: {
    getAllDisplays: () => mockDisplays,
    getPrimaryDisplay: () =>
      mockDisplays[0] ?? { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    getDisplayMatching: (bounds: FakeRect) =>
      mockDisplays.find(
        ({ workArea }) => bounds.x >= workArea.x && bounds.x < workArea.x + workArea.width
      ) ??
      mockDisplays[0] ?? { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    on: (event: string, listener: (...args: unknown[]) => void) => {
      const set = mockDisplayListeners.get(event) ?? new Set()
      set.add(listener)
      mockDisplayListeners.set(event, set)
    },
    removeListener: (event: string, listener: (...args: unknown[]) => void) => {
      mockDisplayListeners.get(event)?.delete(listener)
    }
  }
}))

let WorkbenchWindows: typeof import('../../../src/main/windows/WorkbenchWindows').WorkbenchWindows

beforeAll(async () => {
  ;({ WorkbenchWindows } = await import('../../../src/main/windows/WorkbenchWindows'))
})

class FakeWindow extends EventEmitter {
  static nextId = 1
  readonly id = FakeWindow.nextId++
  title = ''
  bounds: FakeRect
  destroyed = false
  minimized = false
  maximized = false
  fullScreen = false
  shown = 0
  focused = 0
  movedTop = 0
  restored = 0
  setBoundsCalls: FakeRect[] = []
  sent: Array<{ channel: string; payload?: unknown }> = []
  webContents = {
    getURL: () => '',
    send: (channel: string, payload?: unknown) => {
      this.sent.push({ channel, payload })
    }
  }

  constructor(bounds: FakeRect = { x: 100, y: 100, width: 900, height: 670 }) {
    super()
    this.bounds = { ...bounds }
  }

  setTitle(title: string): void {
    this.title = title
  }

  getTitle(): string {
    return this.title
  }

  getBounds(): FakeRect {
    return { ...this.bounds }
  }

  getNormalBounds(): FakeRect {
    return { ...this.bounds }
  }

  setBounds(bounds: FakeRect): void {
    this.bounds = { ...bounds }
    this.setBoundsCalls.push({ ...bounds })
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  isMinimized(): boolean {
    return this.minimized
  }

  isMaximized(): boolean {
    return this.maximized
  }

  isFullScreen(): boolean {
    return this.fullScreen
  }

  restore(): void {
    this.minimized = false
    this.restored++
    this.emit('restore')
  }

  show(): void {
    this.shown++
  }

  moveTop(): void {
    this.movedTop++
  }

  focus(): void {
    this.focused++
  }

  close(): void {
    let prevented = false
    this.emit('close', {
      preventDefault: () => {
        prevented = true
      }
    })
    if (prevented) return
    this.destroyed = true
    this.emit('closed')
  }
}

class FakeIpc {
  handlers = new Map<string, (input: unknown, window: BrowserWindow) => unknown>()
  broadcasts: Array<{ channel: string; payload: unknown }> = []

  handle(channel: string, handler: (input: unknown, window: BrowserWindow) => unknown): void {
    this.handlers.set(channel, handler)
  }

  broadcast(channel: string, payload?: unknown): void {
    this.broadcasts.push({ channel, payload })
  }

  async invoke<T>(channel: string, input: unknown, window: FakeWindow): Promise<T> {
    const handler = this.handlers.get(channel)
    if (!handler) throw new Error(`Missing handler for ${channel}`)
    return (await handler(input, window as unknown as BrowserWindow)) as T
  }
}

beforeEach(() => {
  mockDisplays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }]
  mockDisplayListeners.clear()
})

test('quitting before the floating windows were restored keeps their saved list', async () => {
  mockDisplays = []
  const directory = await mkdtemp(join(tmpdir(), 'cubit-windows-'))
  try {
    const path = join(directory, 'workspace-windows.json')
    const saved = JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      windows: [{ id: randomUUID() }]
    })
    await writeFileAtomically(path, saved)
    const windows = new WorkbenchWindows(directory, {} as TrustedIpc, () => {
      throw new Error('No window should open.')
    })
    await windows.preserveForQuit()
    expect(await readFile(path, 'utf8')).toBe(saved)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('publishes all windows with titles and records, updates on view changes and close', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-windows-'))
  const ipc = new FakeIpc()
  const created = new Map<string, FakeWindow>()
  const windows = new WorkbenchWindows(directory, ipc as unknown as TrustedIpc, (request) => {
    const win = new FakeWindow(request.bounds)
    created.set(request.id, win)
    return win as unknown as BrowserWindow
  })
  try {
    const main = new FakeWindow()
    windows.registerMainWindow(main as unknown as BrowserWindow)
    await windows.initialize()
    expect(main.title).toBe('Main Window')

    const reviewId = randomUUID()
    const logsId = randomUUID()
    await ipc.invoke('workspace:open-window', { id: reviewId }, main)
    await ipc.invoke('workspace:open-window', { id: logsId }, main)
    const reviewWin = created.get(reviewId)!
    const logsWin = created.get(logsId)!

    await ipc.invoke(
      'workspace:report-views',
      {
        views: [
          { kind: 'workItem', entityId: 'item-1', title: 'Review', active: true },
          { kind: 'inbox', entityId: null, title: 'Inbox' },
          { kind: 'ideas', entityId: 'all', title: 'Ideas' }
        ]
      },
      reviewWin
    )
    await ipc.invoke(
      'workspace:report-views',
      {
        views: [
          {
            kind: 'conversation',
            entityId: 'conv-1',
            projectId: 'proj-1',
            title: 'Logs',
            active: true
          }
        ]
      },
      logsWin
    )

    expect(reviewWin.title).toBe('Review and 2 more')
    expect(logsWin.title).toBe('Logs')

    const list = await ipc.invoke<{ ok: true; windows: WorkbenchWindowSummary[] }>(
      'workspace:list-windows',
      undefined,
      main
    )
    expect(list.windows).toEqual([
      { id: MAIN_WINDOW_ID, name: 'Main Window', isMain: true, records: [] },
      {
        id: reviewId,
        name: 'Review and 2 more',
        isMain: false,
        records: [
          { kind: 'workItem', entityId: 'item-1' },
          { kind: 'inbox', entityId: null },
          { kind: 'ideas', entityId: 'all' }
        ]
      },
      {
        id: logsId,
        name: 'Logs',
        isMain: false,
        records: [{ kind: 'conversation', entityId: 'conv-1', projectId: 'proj-1' }]
      }
    ])

    // Closing Logs updates the published list and removes it from saved windows.
    await ipc.invoke('workspace:close-window', undefined, logsWin)
    const afterClose = await ipc.invoke<{ ok: true; windows: WorkbenchWindowSummary[] }>(
      'workspace:list-windows',
      undefined,
      main
    )
    expect(afterClose.windows.map((entry) => entry.name)).toEqual([
      'Main Window',
      'Review and 2 more'
    ])
    const lastBroadcast = ipc.broadcasts.at(-1)
    expect(lastBroadcast?.channel).toBe('workspace:windows-changed')
    expect((lastBroadcast?.payload as WorkbenchWindowSummary[]).map((entry) => entry.id)).toEqual([
      MAIN_WINDOW_ID,
      reviewId
    ])
  } finally {
    await windows.preserveForQuit()
    windows.dispose()
    await rm(directory, { recursive: true, force: true })
  }
})

test('focus restores minimized windows and rescues unreachable windows onto the current screen', async () => {
  const secondScreen: FakeRect = { x: 1920, y: 0, width: 1920, height: 1040 }
  mockDisplays = [
    { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { workArea: secondScreen }
  ]
  const directory = await mkdtemp(join(tmpdir(), 'cubit-windows-'))
  const ipc = new FakeIpc()
  const created = new Map<string, FakeWindow>()
  const windows = new WorkbenchWindows(directory, ipc as unknown as TrustedIpc, (request) => {
    const win = new FakeWindow(request.bounds)
    created.set(request.id, win)
    return win as unknown as BrowserWindow
  })
  try {
    const main = new FakeWindow({ x: 2020, y: 100, width: 900, height: 670 })
    windows.registerMainWindow(main as unknown as BrowserWindow)
    await windows.initialize()

    const floatingId = randomUUID()
    await ipc.invoke(
      'workspace:open-window',
      { id: floatingId, bounds: { x: 100, y: 100, width: 900, height: 670 } },
      main
    )
    const floating = created.get(floatingId)!

    // Reachable minimized window is restored and focused without moving.
    floating.minimized = true
    await ipc.invoke('workspace:focus-window', floatingId, main)
    expect(floating.minimized).toBe(false)
    expect(floating.restored).toBe(1)
    expect(floating.focused).toBe(1)
    expect(floating.setBoundsCalls).toEqual([])

    // Lost window (moved off-screen) is rescued onto the caller's current screen (secondScreen).
    floating.bounds = { x: -2000, y: 100, width: 900, height: 670 }
    await ipc.invoke('workspace:focus-window', floatingId, main)
    expect(floating.bounds).toEqual({ x: 1920, y: 100, width: 900, height: 670 })
    expect(floating.focused).toBe(2)
  } finally {
    await windows.preserveForQuit()
    windows.dispose()
    await rm(directory, { recursive: true, force: true })
  }
})

test('restores saved edge-clipped windows into reach and rechecks when displays change', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-windows-'))
  const ipc = new FakeIpc()
  const requests: WorkbenchWindowRequest[] = []
  const created = new Map<string, FakeWindow>()
  const savedId = randomUUID()
  const reachableId = randomUUID()
  const path = join(directory, 'workspace-windows.json')
  await writeFileAtomically(
    path,
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      windows: [
        { id: savedId, bounds: { x: 1900, y: 100, width: 900, height: 670 } },
        { id: reachableId, bounds: { x: 200, y: 120, width: 900, height: 670 } }
      ]
    })
  )
  const windows = new WorkbenchWindows(directory, ipc as unknown as TrustedIpc, (request) => {
    requests.push(request)
    const win = new FakeWindow(request.bounds)
    created.set(request.id, win)
    return win as unknown as BrowserWindow
  })
  try {
    await windows.initialize()
    // 20 px inside right edge is moved back so its controls can be reached.
    expect(requests.find((r) => r.id === savedId)?.bounds).toEqual({
      x: 1020,
      y: 100,
      width: 900,
      height: 670
    })
    // Already reachable window keeps its exact saved bounds.
    expect(requests.find((r) => r.id === reachableId)?.bounds).toEqual({
      x: 200,
      y: 120,
      width: 900,
      height: 670
    })

    // Removing a monitor moves only the window that became unreachable.
    const moved = created.get(savedId)!
    const stayed = created.get(reachableId)!
    moved.bounds = { x: 2100, y: 100, width: 900, height: 670 }
    emitDisplayEvent('display-removed')
    expect(moved.bounds).toEqual({ x: 1020, y: 100, width: 900, height: 670 })
    expect(stayed.setBoundsCalls).toEqual([])
  } finally {
    await windows.preserveForQuit()
    windows.dispose()
    await rm(directory, { recursive: true, force: true })
  }
})

test('enforces the 32 floating window limit without counting the main window', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-windows-'))
  const ipc = new FakeIpc()
  const windows = new WorkbenchWindows(directory, ipc as unknown as TrustedIpc, (request) => {
    return new FakeWindow(request.bounds) as unknown as BrowserWindow
  })
  try {
    const main = new FakeWindow()
    windows.registerMainWindow(main as unknown as BrowserWindow)
    await windows.initialize()
    for (let index = 0; index < 32; index++) {
      const result = await ipc.invoke<{ ok: boolean }>(
        'workspace:open-window',
        { id: randomUUID() },
        main
      )
      expect(result.ok).toBe(true)
    }
    const extra = await ipc.invoke<{ ok: boolean; error?: string }>(
      'workspace:open-window',
      { id: randomUUID() },
      main
    )
    expect(extra.ok).toBe(false)
    expect(extra.error).toContain('Close a floating window')
  } finally {
    await windows.preserveForQuit()
    windows.dispose()
    await rm(directory, { recursive: true, force: true })
  }
})
