import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { TrustedIpc } from '../../../src/main/TrustedIpc'
import { PERSISTENCE_SCHEMA_VERSION } from '../../../src/main/persistence/schemas'
import { writeFileAtomically } from '../../../src/main/persistence/writeFileAtomically'
import { transferTimeoutMs } from '../../../src/main/windows/ViewTransfers'
import { WorkbenchWindows } from '../../../src/main/windows/WorkbenchWindows'
import type {
  ViewTransferReply,
  ViewTransferRequest,
  WorkbenchWindowReply
} from '../../../src/shared/workbenchWindows'

jest.mock('electron', () => ({ screen: { getAllDisplays: () => [] } }))

class FakeWindow extends EventEmitter {
  readonly webContents = Object.assign(new EventEmitter(), { getURL: () => '', send: jest.fn() })
  readonly show = jest.fn()
  private destroyed = false
  isDestroyed = (): boolean => this.destroyed
  getNormalBounds = (): object => ({ x: 0, y: 0, width: 900, height: 670 })
  destroy = (): void => {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('closed')
  }
}

const asWindow = (window: FakeWindow): BrowserWindow => window as unknown as BrowserWindow

let directory: string
let settle: () => Promise<void> = async () => undefined

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-windows-'))
})

afterEach(async () => {
  jest.useRealTimers()
  await settle()
  await rm(directory, { recursive: true, force: true })
})

async function setup(): Promise<{
  windows: WorkbenchWindows
  source: FakeWindow
  created: FakeWindow[]
  sent: jest.Mock
  transfer: (request: ViewTransferRequest, window?: FakeWindow) => Promise<ViewTransferReply>
  shown: (window: FakeWindow, revision: number, views: string[]) => Promise<WorkbenchWindowReply>
  start: (copy?: boolean) => Promise<{ transferId: string; destination: FakeWindow }>
  savedWindows: () => Promise<unknown[]>
}> {
  const handlers = new Map<string, (input: unknown, window: BrowserWindow) => unknown>()
  const sent = jest.fn()
  const created: FakeWindow[] = []
  const ipc = {
    handle: (channel: string, handler: (input: unknown, window: BrowserWindow) => unknown) =>
      handlers.set(channel, handler),
    send: sent
  } as unknown as TrustedIpc
  const windows = new WorkbenchWindows(directory, ipc, () => {
    const window = new FakeWindow()
    created.push(window)
    return asWindow(window)
  })
  await windows.initialize()
  const source = new FakeWindow()
  settle = async () => {
    await windows.preserveForQuit()
    source.destroy()
  }
  const transfer = async (
    request: ViewTransferRequest,
    window = source
  ): Promise<ViewTransferReply> =>
    (await handlers.get('workspace:transfer')!(request, asWindow(window))) as ViewTransferReply
  return {
    windows,
    source,
    created,
    sent,
    transfer,
    shown: async (window, revision, views) =>
      (await handlers.get('workspace:views-shown')!(
        { revision, views },
        asWindow(window)
      )) as WorkbenchWindowReply,
    start: async (copy = false) => {
      const reply = await transfer({
        action: 'start',
        window: { id: randomUUID() },
        views: ['login', 'tests'],
        copy
      })
      if (!reply.ok) throw new Error(reply.error)
      return { transferId: reply.transferId, destination: created.at(-1)! }
    },
    savedWindows: async () => {
      await windows.preserveForQuit()
      return JSON.parse(await readFile(join(directory, 'workspace-windows.json'), 'utf8')).windows
    }
  }
}

test('quitting before the floating windows were restored keeps their saved list', async () => {
  settle = async () => undefined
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
})

test('a transfer waits for the new window to show the views before it can complete', async () => {
  const { start, transfer, shown, savedWindows } = await setup()
  const { transferId, destination } = await start()
  const answered = jest.fn()
  const waiting = transfer({ action: 'wait', transferId }).then(answered)
  expect(await transfer({ action: 'complete', transferId })).toMatchObject({ ok: false })
  expect(answered).not.toHaveBeenCalled()

  await shown(destination, 0, ['login', 'tests'])
  await waiting
  expect(answered).toHaveBeenCalledWith({ ok: true, transferId })
  expect(destination.show).not.toHaveBeenCalled()

  expect(await transfer({ action: 'complete', transferId })).toEqual({ ok: true, transferId })
  expect(destination.show).toHaveBeenCalledTimes(1)
  expect(await savedWindows()).toHaveLength(1)
})

test('later edits are sent on and need a confirmation of their own', async () => {
  const { start, transfer, shown, sent } = await setup()
  const { transferId, destination } = await start()
  await shown(destination, 0, ['login', 'tests'])
  await transfer({ action: 'wait', transferId })

  const views = [{ id: 'login', values: { draft: 'new text' } }, { id: 'tests' }]
  const answered = jest.fn()
  const updating = transfer({ action: 'update', transferId, views }).then(answered)
  expect(sent).toHaveBeenCalledWith(destination, 'workspace:views-updated', { revision: 1, views })
  await shown(destination, 0, ['login', 'tests'])
  expect(await transfer({ action: 'complete', transferId })).toMatchObject({ ok: false })
  expect(answered).not.toHaveBeenCalled()

  await shown(destination, 1, ['login', 'tests'])
  await updating
  expect(answered).toHaveBeenCalledWith({ ok: true, transferId })
})

test.each([
  [
    'fails to load',
    (window: FakeWindow) =>
      window.webContents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', '', true),
    'The new window could not load.'
  ],
  [
    'crashes',
    (window: FakeWindow) => window.webContents.emit('render-process-gone', {}, {}),
    'The new window stopped unexpectedly.'
  ],
  ['is closed', (window: FakeWindow) => window.destroy(), 'The new window was closed.']
])('a new window that %s is removed and the reason is named', async (_name, fail, error) => {
  const { start, transfer, savedWindows } = await setup()
  const { transferId, destination } = await start()
  fail(destination)
  expect(await transfer({ action: 'wait', transferId })).toEqual({ ok: false, error })
  expect(await transfer({ action: 'complete', transferId })).toMatchObject({ ok: false })
  expect(destination.isDestroyed()).toBe(true)
  expect(await savedWindows()).toEqual([])
})

test('a new window that lacks a view is removed', async () => {
  const { start, transfer, shown } = await setup()
  const { transferId, destination } = await start()
  await shown(destination, 0, ['login'])
  expect(await transfer({ action: 'wait', transferId })).toEqual({
    ok: false,
    error: 'The new window could not show every view.'
  })
  expect(destination.isDestroyed()).toBe(true)
})

test('a new window that does not answer in time is removed', async () => {
  const { start, transfer } = await setup()
  jest.useFakeTimers()
  const { transferId, destination } = await start()
  const waiting = transfer({ action: 'wait', transferId })
  jest.advanceTimersByTime(transferTimeoutMs)
  expect(await waiting).toEqual({
    ok: false,
    error: 'The new window did not answer in time.'
  })
  expect(destination.isDestroyed()).toBe(true)
})

test('a confirmation after a cancellation moves nothing and leaves no window', async () => {
  const { start, transfer, shown, savedWindows } = await setup()
  const { transferId, destination } = await start()
  const waiting = transfer({ action: 'wait', transferId })
  expect(await transfer({ action: 'cancel', transferId })).toEqual({ ok: true, transferId })
  await shown(destination, 0, ['login', 'tests'])
  expect(await waiting).toMatchObject({ ok: false })
  expect(await transfer({ action: 'complete', transferId })).toMatchObject({ ok: false })
  expect(destination.isDestroyed()).toBe(true)
  expect(destination.show).not.toHaveBeenCalled()
  expect(await savedWindows()).toEqual([])
})

test('transfers are independent and belong to the window that started them', async () => {
  const { start, transfer, shown } = await setup()
  const first = await start()
  const second = await start(true)
  expect(
    await transfer({ action: 'cancel', transferId: second.transferId }, new FakeWindow())
  ).toMatchObject({ ok: false })
  await transfer({ action: 'cancel', transferId: first.transferId })
  await shown(second.destination, 0, ['login', 'tests'])
  expect(await transfer({ action: 'complete', transferId: second.transferId })).toMatchObject({
    ok: true
  })
  expect(second.destination.isDestroyed()).toBe(false)
})

test('closing the source after completion keeps the new window', async () => {
  const { start, transfer, shown, source, savedWindows } = await setup()
  const { transferId, destination } = await start()
  await shown(destination, 0, ['login', 'tests'])
  const completing = transfer({ action: 'complete', transferId })
  source.destroy()
  expect(await completing).toEqual({ ok: true, transferId })
  expect(destination.isDestroyed()).toBe(false)
  expect(await savedWindows()).toHaveLength(1)
})

test('closing the source or quitting during a transfer keeps no unfinished window', async () => {
  const { start, source, savedWindows } = await setup()
  const { destination } = await start()
  expect(await savedWindows()).toEqual([])
  source.destroy()
  expect(destination.isDestroyed()).toBe(true)
})
