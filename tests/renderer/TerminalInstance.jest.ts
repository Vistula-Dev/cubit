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
    modes = { bracketedPasteMode: false }
    paste = jest.fn()
    write = jest.fn()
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
let frames: Map<number, FrameRequestCallback>
let nextFrame: number
let onEvent: (event: { sessionId: string; data: string; finished?: boolean }) => void
function flushFrames(): void {
  const pending = [...frames.values()]
  frames.clear()
  for (const callback of pending) callback(0)
}

beforeEach(() => {
  frames = new Map()
  nextFrame = 0
  request = jest.fn(async (value: { action: string }) =>
    value.action === 'open' ? { ok: true, sessionId: 'session' } : { ok: true }
  )
  Object.assign(globalThis, {
    window: {
      api: {
        terminal: {
          request,
          onEvent: (listener: typeof onEvent) => {
            onEvent = listener
            return () => {}
          }
        }
      }
    },
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = ++nextFrame
      frames.set(id, callback)
      return id
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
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
  host = Object.assign(new EventTarget(), { clientWidth: 816, clientHeight: 400 })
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
  flushFrames()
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
  flushFrames()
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
  flushFrames()
  await waitingForAttach
  expect(request.mock.calls.map(([value]) => value.action)).toEqual(['open', 'attach'])
  host.clientWidth = 1016
  instance.fit()
  flushFrames()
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

test('batches output and defers hidden terminal writes until shown', async () => {
  const instance = new TerminalInstance(scope, shell, {})
  const starting = instance.start()
  instance.mount(host as HTMLElement, jest.fn())
  flushFrames()
  await starting
  const terminal = instance.terminal as unknown as { write: jest.Mock }
  onEvent({ sessionId: 'session', data: 'one' })
  onEvent({ sessionId: 'session', data: 'two' })
  flushFrames()
  expect(terminal.write).not.toHaveBeenCalled()
  instance.setVisible(true)
  flushFrames()
  expect(terminal.write).toHaveBeenCalledTimes(1)
  expect(terminal.write).toHaveBeenCalledWith('onetwo')
  instance.dispose()
})

test('coalesces fitting per frame and delays resize requests until resizing settles', async () => {
  jest.useFakeTimers()
  try {
    const instance = new TerminalInstance(scope, shell, {})
    const starting = instance.start()
    instance.mount(host as HTMLElement, jest.fn())
    instance.fit()
    instance.fit()
    expect(frames.size).toBe(1)
    flushFrames()
    await starting
    flushFrames()
    request.mockClear()
    host.clientWidth = 916
    instance.fit()
    instance.fit()
    expect(frames.size).toBe(1)
    flushFrames()
    host.clientWidth = 1016
    instance.fit()
    flushFrames()
    expect(request).not.toHaveBeenCalled()
    jest.advanceTimersByTime(100)
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith({
      action: 'resize',
      sessionId: 'session',
      columns: 100,
      rows: 20
    })
    instance.dispose()
  } finally {
    jest.useRealTimers()
  }
})

test('menu and shortcut paste wait for confirmation before sending the original lines', async () => {
  const instance = new TerminalInstance(scope, shell, {})
  const ask = jest.fn()
  instance.mount(host as HTMLElement, jest.fn(), ask)
  const text = 'cd app\r\ndel *.log\r\ndir\r\n'
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { readText: async () => text }
  })
  try {
    await instance.paste()
    expect(instance.terminal.paste).not.toHaveBeenCalled()
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ text, lines: 3 }))
    ask.mock.calls[0][0].accept(false)
    expect(instance.terminal.paste).toHaveBeenCalledWith(text)
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original)
    else Reflect.deleteProperty(navigator, 'clipboard')
    instance.dispose()
  }
})
test('native shortcut and middle-click use event text and respect live bracketed paste mode', () => {
  const instance = new TerminalInstance(scope, shell, {})
  const ask = jest.fn()
  instance.mount(host as HTMLElement, jest.fn(), ask)
  const paste = (text: string): void => {
    const event = Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { getData: () => text }
    })
    expect((host as HTMLElement).dispatchEvent(event)).toBe(false)
  }
  paste('one')
  expect(instance.terminal.paste).toHaveBeenCalledWith('one')
  paste('one\ntwo\rthree')
  expect(instance.terminal.paste).toHaveBeenCalledTimes(1)
  ask.mock.calls[0][0].accept(true)
  expect(instance.terminal.paste).toHaveBeenLastCalledWith('one two three')
  paste('one\r\n')
  expect(instance.terminal.paste).toHaveBeenLastCalledWith('one\r\n')
  Object.assign(instance.terminal.modes, { bracketedPasteMode: true })
  paste('a\nb')
  expect(instance.terminal.paste).toHaveBeenLastCalledWith('a\nb')
  expect(ask).toHaveBeenCalledTimes(1)
  instance.dispose()
})
