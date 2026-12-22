type Handler = (event: unknown, input?: unknown) => unknown

const handlers = new Map<string, Handler>()
const fromWebContents = jest.fn()
const getAllWindows = jest.fn()
jest.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
  BrowserWindow: { fromWebContents, getAllWindows }
}))

const url = 'file:///cubit/index.html'
let TrustedIpc: typeof import('../../src/main/TrustedIpc').TrustedIpc

beforeAll(async () => {
  ;({ TrustedIpc } = await import('../../src/main/TrustedIpc'))
})

function request(window: unknown, frameUrl = url, topFrame = true): unknown {
  const senderFrame = { url: frameUrl }
  fromWebContents.mockReturnValue(window)
  return handlers.get('cubit:test')!(
    { senderFrame, sender: { mainFrame: topFrame ? senderFrame : {} } },
    'input'
  )
}

test('only the top frame of a trusted window reaches a handler', () => {
  const window = {}
  const handler = jest.fn(() => 'reply')
  new TrustedIpc((candidate, page) => candidate === window && page === url).handle(
    'cubit:test',
    handler
  )
  expect(request(window)).toBe('reply')
  expect(handler).toHaveBeenCalledWith('input', window)
  handler.mockClear()
  expect(() => request(null)).toThrow('Untrusted cubit:test request.')
  expect(() => request({})).toThrow('Untrusted cubit:test request.')
  expect(() => request(window, url, false)).toThrow('Untrusted cubit:test request.')
  expect(() => request(window, 'https://example.com/')).toThrow('Untrusted cubit:test request.')
  expect(handler).not.toHaveBeenCalled()
})

test('broadcasts skip destroyed windows and windows showing another page', () => {
  const window = (page: string, destroyed = false): { webContents: { send: jest.Mock } } =>
    ({
      isDestroyed: () => destroyed,
      webContents: { getURL: () => page, send: jest.fn() }
    }) as never
  const windows = [window(url), window('https://example.com/'), window(url, true)]
  getAllWindows.mockReturnValue(windows)
  new TrustedIpc((_window, page) => page === url).broadcast('cubit:changed', 1)
  expect(windows.map(({ webContents }) => webContents.send.mock.calls)).toEqual([
    [['cubit:changed', 1]],
    [],
    []
  ])
})
