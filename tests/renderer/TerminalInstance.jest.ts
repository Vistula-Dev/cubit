jest.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    element?: {
      querySelector: () => { getBoundingClientRect: () => { width: number; height: number } }
    }
    parser = { registerOscHandler: jest.fn() }
    resizeListener?: (size: { cols: number; rows: number }) => void
    dataListener?: (data: string) => void
    onData(listener: (data: string) => void): void {
      this.dataListener = listener
    }
    onResize(listener: (size: { cols: number; rows: number }) => void): void {
      this.resizeListener = listener
    }
    open(): void {
      this.element = {
        querySelector: () => ({
          getBoundingClientRect: () => ({ width: this.cols * 10, height: this.rows * 20 })
        })
      }
    }
    resize(cols: number, rows: number): void {
      this.cols = cols
      this.rows = rows
      this.resizeListener?.({ cols, rows })
    }
    loadAddon = jest.fn()
    dispose = jest.fn()
  }
}))

const { TerminalInstance } = jest.requireActual<
  typeof import('../../src/renderer/src/components/terminal/TerminalInstance')
>('../../src/renderer/src/components/terminal/TerminalInstance')

const scope = { projectId: 'project', workItemId: null }
const shell = { id: 'powershell', name: 'PowerShell' }
let request: jest.Mock
let host: { clientWidth: number; clientHeight: number }

beforeEach(() => {
  request = jest.fn(async (value: { action: string }) =>
    value.action === 'open' ? { ok: true, sessionId: 'session' } : { ok: true }
  )
  Object.assign(globalThis, {
    window: { api: { terminal: { request, onEvent: () => () => {} } } },
    ResizeObserver: class {
      observe = jest.fn()
      disconnect = jest.fn()
    },
    getComputedStyle: () => ({
      paddingLeft: '0',
      paddingRight: '0',
      paddingTop: '0',
      paddingBottom: '0'
    })
  })
  host = { clientWidth: 816, clientHeight: 400 }
})

test('starts at measured dimensions and synchronizes a resize during startup before accepting input', async () => {
  let finishOpen!: (value: unknown) => void
  request.mockImplementation((value: { action: string }) =>
    value.action === 'open'
      ? new Promise((resolve) => {
          finishOpen = resolve
        })
      : Promise.resolve({ ok: true })
  )
  const instance = new TerminalInstance(scope, shell, {})
  const starting = instance.start()
  expect(request).not.toHaveBeenCalled()
  instance.mount(host as HTMLElement, jest.fn())
  await Promise.resolve()
  expect(request).toHaveBeenCalledWith({
    action: 'open',
    scope,
    shellId: 'powershell',
    columns: 80,
    rows: 20
  })
  host.clientWidth = 1016
  instance.fit()
  ;(instance.terminal as unknown as { dataListener: (data: string) => void }).dataListener('x')
  expect(request.mock.calls.map(([value]) => value.action)).toEqual(['open'])
  finishOpen({ ok: true, sessionId: 'session' })
  await starting
  expect(request.mock.calls.map(([value]) => value.action)).toEqual(['open', 'resize', 'attach'])
  expect(request).toHaveBeenCalledWith({
    action: 'resize',
    sessionId: 'session',
    columns: 100,
    rows: 20
  })
  ;(instance.terminal as unknown as { dataListener: (data: string) => void }).dataListener('x')
  expect(request).toHaveBeenCalledWith({ action: 'input', sessionId: 'session', data: 'x' })
  instance.dispose()
})

test('does not start a shell if disposed before a measurable pane exists', async () => {
  const instance = new TerminalInstance(scope, shell, {})
  const starting = instance.start()
  host.clientWidth = 0
  instance.mount(host as HTMLElement, jest.fn())
  instance.dispose()
  await starting
  expect(request).not.toHaveBeenCalled()
})

test('guards input and synchronizes resizes that occur while attach is in flight', async () => {
  let attachStarted!: () => void
  const waitingForAttach = new Promise<void>((resolve) => {
    attachStarted = resolve
  })
  let finishAttach!: (value: unknown) => void
  request.mockImplementation((value: { action: string }) => {
    if (value.action === 'open') return Promise.resolve({ ok: true, sessionId: 'session' })
    if (value.action === 'attach') {
      attachStarted()
      return new Promise((resolve) => {
        finishAttach = resolve
      })
    }
    return Promise.resolve({ ok: true })
  })
  const instance = new TerminalInstance(scope, shell, {})
  const starting = instance.start()
  instance.mount(host as HTMLElement, jest.fn())
  await waitingForAttach
  expect(request.mock.calls.map(([value]) => value.action)).toEqual(['open', 'attach'])
  host.clientWidth = 1016
  instance.fit()
  ;(instance.terminal as unknown as { dataListener: (data: string) => void }).dataListener('x')
  expect(request.mock.calls.map(([value]) => value.action)).toEqual(['open', 'attach'])
  finishAttach({ ok: true })
  await starting
  expect(request.mock.calls.map(([value]) => value.action)).toEqual(['open', 'attach', 'resize'])
  expect(request).toHaveBeenCalledWith({
    action: 'resize',
    sessionId: 'session',
    columns: 100,
    rows: 20
  })
  instance.dispose()
})
