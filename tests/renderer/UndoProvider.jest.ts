const mockStates: unknown[] = []
let mockStateIndex = 0
let mockCleanups: (() => void)[] = []
const mockPlatform = { isMac: false }

jest.mock('react', () => ({
  createContext: () => ({ Provider: 'provider' }),
  useCallback: (callback: unknown) => callback,
  useContext: jest.fn(),
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect()
    if (cleanup) mockCleanups.push(cleanup)
  },
  useRef: (initial: unknown) => {
    const index = mockStateIndex++
    mockStates[index] ??= { current: initial }
    return mockStates[index]
  },
  useState: (initial: unknown) => {
    const index = mockStateIndex++
    mockStates[index] ??= initial
    return [
      mockStates[index],
      (next: unknown) => {
        mockStates[index] = typeof next === 'function' ? next(mockStates[index]) : next
      }
    ]
  }
}))
jest.mock('react/jsx-runtime', () => ({
  Fragment: 'fragment',
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props })
}))
jest.mock('@mantine/core', () => ({ Text: 'text' }))
jest.mock('../../src/renderer/src/components/GlobalNoticeStack', () => ({
  GlobalNotice: 'notice',
  NoticeAction: 'button'
}))
jest.mock('../../src/renderer/src/components/workbench/useEditingRequest', () => ({}))
jest.mock('../../src/renderer/src/utils/platform', () => mockPlatform)

import { UndoNotice } from '../../src/renderer/src/components/undo/UndoNotice'
import { UndoProvider } from '../../src/renderer/src/components/undo/UndoProvider'
import type { UndoableAction } from '../../src/renderer/src/components/undo/useUndo'

interface TestElement {
  type: unknown
  props: Record<string, unknown> & { children?: unknown }
}
interface TestNotice {
  texts: unknown[]
  undoDisabled: unknown
  pressUndo: () => void
  dismiss: () => void
  props: Record<string, (event: { target: unknown }) => void>
}

let onKeyDown: ((event: unknown) => void) | undefined

function elements(value: unknown): TestElement[] {
  if (Array.isArray(value)) return value.flatMap(elements)
  if (!value || typeof value !== 'object' || !('type' in value)) return []
  const element = value as TestElement
  if (element.type === UndoNotice) return elements(UndoNotice(element.props as never))
  return [element, ...elements(element.props.children), ...elements(element.props.actions)]
}

/** Renders the provider again and reads the notices a user would see. */
function render(): {
  perform: (action: UndoableAction) => Promise<string | null>
  notices: TestNotice[]
} {
  mockStateIndex = 0
  mockCleanups.forEach((cleanup) => cleanup())
  mockCleanups = []
  const tree = elements(UndoProvider({ children: null }))
  return {
    perform: tree.find(({ type }) => type === 'provider')!.props.value as never,
    notices: tree
      .filter(({ type }) => type === 'notice')
      .map((notice) => {
        const inside = elements(notice)
        const button = inside.find(({ type }) => type === 'button')!
        return {
          texts: inside.filter(({ type }) => type === 'text').map(({ props }) => props.children),
          undoDisabled: button.props.disabled,
          pressUndo: button.props.onClick as () => void,
          dismiss: notice.props.onDismiss as () => void,
          props: notice.props as TestNotice['props']
        }
      })
  }
}

function action(message: string, overrides: Partial<UndoableAction> = {}): UndoableAction {
  return { message, run: async () => null, undo: async () => null, ...overrides }
}

function press(focusedIn: string | null, event: object = {}): jest.Mock {
  const preventDefault = jest.fn()
  const target = Object.assign(new Element(), {
    closest: (selector: string) => (focusedIn && selector.includes(focusedIn) ? {} : null)
  })
  onKeyDown?.({ key: 'z', ctrlKey: true, metaKey: false, target, preventDefault, ...event })
  return preventDefault
}

const settle = (): Promise<void> => jest.advanceTimersByTimeAsync(0).then(() => undefined)

beforeEach(() => {
  jest.useFakeTimers()
  mockStates.length = 0
  mockCleanups = []
  mockPlatform.isMac = false
  onKeyDown = undefined
  Object.assign(globalThis, {
    document: { activeElement: 'body' },
    Element: class {},
    window: {
      addEventListener: (_type: string, listener: typeof onKeyDown) => (onKeyDown = listener),
      removeEventListener: () => (onKeyDown = undefined)
    }
  })
})
afterEach(() => jest.useRealTimers())

test('an action runs at once and Undo brings the record back', async () => {
  let archived = false
  const running = render().perform(
    action('Record archived', {
      run: async () => {
        archived = true
        return null
      },
      undo: async () => {
        archived = false
        return null
      }
    })
  )
  expect(archived).toBe(true)
  expect(await running).toBeNull()
  const [notice] = render().notices
  expect(notice.texts).toEqual(['Record archived'])
  notice.pressUndo()
  await settle()
  expect(archived).toBe(false)
  expect(render().notices).toEqual([])
})

test('a failed action returns its error and offers no Undo', async () => {
  const error = await render().perform(action('Archived', { run: async () => 'It is locked.' }))
  expect(error).toBe('It is locked.')
  expect(render().notices).toEqual([])
})

test('the notice leaves after ten seconds or the seconds of the action, and on dismissal', async () => {
  await render().perform(action('Archived'))
  await render().perform(action('Text discarded', { seconds: 30 }))
  await render().perform(action('Closed'))
  render().notices[2].dismiss()
  jest.advanceTimersByTime(9_999)
  expect(render().notices.map(({ texts }) => texts[0])).toEqual(['Archived', 'Text discarded'])
  jest.advanceTimersByTime(1)
  expect(render().notices.map(({ texts }) => texts[0])).toEqual(['Text discarded'])
  jest.advanceTimersByTime(20_000)
  expect(render().notices).toEqual([])
})

test.each([
  ['pointer', 'onPointerEnter', 'onPointerLeave'],
  ['focus', 'onFocus', 'onBlur']
])('the %s on the notice keeps it for the time that was left', async (_name, enter, leave) => {
  await render().perform(action('Archived'))
  jest.advanceTimersByTime(4_000)
  render().notices[0].props[enter]({ target: 'undo' })
  jest.advanceTimersByTime(60_000)
  render().notices[0].props[leave]({ target: 'undo' })
  jest.advanceTimersByTime(5_999)
  expect(render().notices).toHaveLength(1)
  jest.advanceTimersByTime(1)
  expect(render().notices).toEqual([])
})

test('switching to another window does not end the pause of the focused notice', async () => {
  await render().perform(action('Archived'))
  render().notices[0].props.onFocus({ target: 'undo' })
  Object.assign(document, { activeElement: 'undo' })
  render().notices[0].props.onBlur({ target: 'undo' })
  jest.advanceTimersByTime(60_000)
  expect(render().notices).toHaveLength(1)
})

test('two quick presses run undo once and the slow undo keeps its notice', async () => {
  let finish: (error: string | null) => void = () => {}
  const undo = jest.fn(() => new Promise<string | null>((resolve) => (finish = resolve)))
  await render().perform(action('Archived', { undo }))
  const [notice] = render().notices
  notice.pressUndo()
  notice.pressUndo()
  press(null)
  expect(undo).toHaveBeenCalledTimes(1)
  jest.advanceTimersByTime(60_000)
  expect(render().notices[0].undoDisabled).toBe(true)
  finish(null)
  await settle()
  expect(render().notices).toEqual([])
})

test('a failed undo shows its error, stays and can be tried again', async () => {
  const undo = jest
    .fn<Promise<string | null>, []>()
    .mockResolvedValueOnce('The file is in use.')
    .mockRejectedValueOnce(new Error('internal detail'))
    .mockResolvedValueOnce(null)
  await render().perform(action('Archived', { undo }))
  render().notices[0].pressUndo()
  await settle()
  jest.advanceTimersByTime(60_000)
  expect(render().notices[0].texts).toEqual(['Archived', 'The file is in use.'])
  expect(render().notices[0].undoDisabled).toBe(false)
  render().notices[0].pressUndo()
  await settle()
  expect(render().notices[0].texts).toEqual(['Archived', 'The action could not be undone.'])
  render().notices[0].pressUndo()
  await settle()
  expect(undo).toHaveBeenCalledTimes(3)
  expect(render().notices).toEqual([])
})

test('Ctrl+Z undoes the newest open notice and does nothing without one', async () => {
  render()
  expect(press(null)).not.toHaveBeenCalled()
  const older = jest.fn(async () => null)
  const newer = jest.fn(async () => null)
  await render().perform(action('Older', { undo: older }))
  await render().perform(action('Newer', { undo: newer }))
  render()
  expect(press(null)).toHaveBeenCalledTimes(1)
  await settle()
  expect(newer).toHaveBeenCalledTimes(1)
  expect(older).not.toHaveBeenCalled()
  render()
  press(null)
  expect(older).toHaveBeenCalledTimes(1)
})

test.each(['input', 'textarea', '[contenteditable="true"]', '[data-terminal-panel]'])(
  'Ctrl+Z in %s belongs to that place',
  async (place) => {
    const undo = jest.fn(async () => null)
    await render().perform(action('Archived', { undo }))
    render()
    expect(press(place)).not.toHaveBeenCalled()
    expect(undo).not.toHaveBeenCalled()
  }
)

test('Ctrl+Z on a control without typing, such as a readonly select, still undoes', async () => {
  const undo = jest.fn(async () => null)
  await render().perform(action('Archived', { undo }))
  render()
  const target = Object.assign(new Element(), {
    closest: (selector: string) => (selector.includes('[readonly]') ? null : {})
  })
  press(null, { target })
  expect(undo).toHaveBeenCalledTimes(1)
})

test('only the plain platform shortcut undoes', async () => {
  const undo = jest.fn(async () => null)
  await render().perform(action('Archived', { undo }))
  render()
  press(null, { shiftKey: true })
  press(null, { altKey: true })
  press(null, { repeat: true })
  press(null, { defaultPrevented: true })
  press(null, { key: 'y' })
  press(null, { ctrlKey: false, metaKey: true })
  expect(undo).not.toHaveBeenCalled()
  mockPlatform.isMac = true
  press(null)
  expect(undo).not.toHaveBeenCalled()
  press(null, { ctrlKey: false, metaKey: true })
  expect(undo).toHaveBeenCalledTimes(1)
})
