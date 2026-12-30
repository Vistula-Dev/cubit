import { EventEmitter } from 'node:events'
import type { BrowserWindow, Session, WebContents } from 'electron'

const browserSession = Object.assign(new EventEmitter(), {
  setPermissionRequestHandler: jest.fn(),
  setPermissionCheckHandler: jest.fn(),
  webRequest: {
    onBeforeRequest: jest.fn()
  },
  availableSpellCheckerLanguages: ['en-US'],
  setSpellCheckerEnabled: jest.fn(),
  setSpellCheckerLanguages: jest.fn(),
  isPersistent: () => false,
  addWordToSpellCheckerDictionary: jest.fn()
})

const fromPartition = jest.fn(() => browserSession as unknown as Session)
const getPreferredSystemLanguages = jest.fn(() => ['en-US'])

jest.mock('electron', () => ({
  app: { getPreferredSystemLanguages },
  session: { fromPartition }
}))

let registerWorkspaceBrowser: typeof import('../../../src/main/windows/registerWorkspaceBrowser').registerWorkspaceBrowser

beforeAll(async () => {
  ;({ registerWorkspaceBrowser } =
    await import('../../../src/main/windows/registerWorkspaceBrowser'))
})

function createMockWindow(): BrowserWindow {
  const webContents = Object.assign(new EventEmitter(), {
    send: jest.fn(),
    isDestroyed: () => false,
    getURL: () => 'app://cubit'
  })
  return { webContents } as unknown as BrowserWindow
}

test('opening 20 floating windows attaches at most one will-download listener and configures the shared session once', () => {
  const windows: BrowserWindow[] = []
  for (let i = 0; i < 20; i++) {
    const window = createMockWindow()
    windows.push(window)
    registerWorkspaceBrowser(window)
  }

  expect(fromPartition).toHaveBeenCalledTimes(20)
  expect(fromPartition).toHaveBeenCalledWith('supporting-browser')
  expect(browserSession.listenerCount('will-download')).toBe(1)
  expect(browserSession.setPermissionRequestHandler).toHaveBeenCalledTimes(1)
  expect(browserSession.setPermissionCheckHandler).toHaveBeenCalledTimes(1)
  expect(browserSession.webRequest.onBeforeRequest).toHaveBeenCalledTimes(1)

  const downloadEvent = { preventDefault: jest.fn() }
  browserSession.emit('will-download', downloadEvent)
  expect(downloadEvent.preventDefault).toHaveBeenCalledTimes(1)

  // Every window still enforces webview attachment restrictions independently.
  const lastWindow = windows.at(-1)!
  const attachEvent = { preventDefault: jest.fn() }
  const preferences: Record<string, unknown> = { preload: 'bad.js', nodeIntegration: true }
  ;(lastWindow.webContents as unknown as EventEmitter).emit(
    'will-attach-webview',
    attachEvent,
    preferences,
    { partition: 'supporting-browser', src: 'https://example.com' }
  )
  expect(attachEvent.preventDefault).not.toHaveBeenCalled()
  expect(preferences.preload).toBeUndefined()
  expect(preferences.nodeIntegration).toBe(false)
  expect(preferences.sandbox).toBe(true)

  // Attached webviews still receive navigation guards and spellchecking.
  const guest = Object.assign(new EventEmitter(), {
    session: browserSession,
    setWindowOpenHandler: jest.fn(),
    isDestroyed: () => false,
    getURL: () => 'https://example.com'
  }) as unknown as WebContents
  ;(lastWindow.webContents as unknown as EventEmitter).emit('did-attach-webview', {}, guest)
  expect(guest.setWindowOpenHandler).toHaveBeenCalledTimes(1)
  const navEvent = { preventDefault: jest.fn() }
  ;(guest as unknown as EventEmitter).emit('will-navigate', navEvent, 'file:///etc/passwd')
  expect(navEvent.preventDefault).toHaveBeenCalledTimes(1)
})
