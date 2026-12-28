let mockRequests: unknown
let mockTab: { focused: boolean } | null = null
let mockEffects: (() => void)[] = []
const mockTabContext = {}

jest.mock('react', () => ({
  createContext: () => ({}),
  useContext: (context: unknown) => (context === mockTabContext ? mockTab : mockRequests),
  useEffect: (effect: () => void) => mockEffects.push(effect),
  useRef: () => ({ current: null }),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot()
}))
jest.mock('../../src/renderer/src/components/workbench/tabContext', () => ({
  TabContext: mockTabContext
}))

import type { Place } from '../../src/shared/place'
import {
  PlaceRequests,
  type PlaceLocation
} from '../../src/renderer/src/components/navigation/PlaceRequests'
import { usePlaceTarget } from '../../src/renderer/src/components/navigation/usePlaceTarget'

const conversationId = '00000000-0000-4000-8000-000000000001'
const turnId = '00000000-0000-4000-8000-000000000002'
const message = (messageId: string): Place => ({
  kind: 'message',
  conversationId,
  turnId,
  messageId
})
const first = message('00000000-0000-4000-8000-000000000003')
const second = message('00000000-0000-4000-8000-000000000004')
const found: PlaceLocation = { content: null, exists: true }

/** An element that records how it was revealed, inside one closed section. */
class FakeElement {
  jumps = 0
  focused = 0
  tabIndex = 0
  attributes = new Set<string>()
  section = { open: false, parentElement: null }
  scrollIntoView = (): void => void this.jumps++
  focus = (): void => void this.focused++
  matches = (): boolean => false
  hasAttribute = (name: string): boolean => this.attributes.has(name)
  setAttribute = (name: string): void => void this.attributes.add(name)
  removeAttribute = (name: string): void => void this.attributes.delete(name)
  closest = (): object => this.section
}

let requests: PlaceRequests

/** Draws the element that shows the place, or an update of it. */
function draw(place: Place, element: FakeElement): void {
  mockEffects = []
  // The test harness provides mocked React hooks.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const ref = usePlaceTarget(place) as { current: unknown }
  ref.current = element
  for (const effect of mockEffects) effect()
}
const open = (place: Place, location = found): ReturnType<PlaceRequests['open']> =>
  requests.open(place, async () => location, jest.fn())
const located = async (): Promise<void> => {
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
}

beforeEach(() => {
  jest.useFakeTimers()
  requests = new PlaceRequests()
  mockRequests = requests
  mockTab = null
})
afterEach(() => {
  jest.runAllTimers()
  jest.useRealTimers()
})

test('jumps once per call, and again when the same place is asked for again', async () => {
  const element = new FakeElement()
  const opened = open(first)
  await located()
  draw(first, element)
  await expect(opened).resolves.toBe('opened')
  expect(element).toMatchObject({ jumps: 1, focused: 1, section: { open: true } })
  expect(element.hasAttribute('data-place-highlight')).toBe(true)

  // Later updates of the Conversation draw the element again.
  draw(first, element)
  draw(first, element)
  expect(element).toMatchObject({ jumps: 1, focused: 1 })
  jest.runAllTimers()
  expect(element.hasAttribute('data-place-highlight')).toBe(false)

  const again = open(first)
  await located()
  draw(first, element)
  await expect(again).resolves.toBe('opened')
  expect(element.jumps).toBe(2)
})

test('waits for content that is drawn late and in the focused view', async () => {
  const element = new FakeElement()
  const settled = jest.fn()
  void open(first).then(settled)
  await located()
  draw(second, new FakeElement())
  mockTab = { focused: false }
  draw(first, element)
  await located()
  expect(settled).not.toHaveBeenCalled()
  expect(element.jumps).toBe(0)

  mockTab = { focused: true }
  draw(first, element)
  await located()
  expect(settled).toHaveBeenCalledWith('opened')
  expect(element.jumps).toBe(1)
})

test('reports a missing record after showing its closest parent, without a later jump', async () => {
  const show = jest.fn()
  const parent: PlaceLocation = { content: { kind: 'inbox' }, exists: false }
  await expect(requests.open(first, async () => parent, show)).resolves.toBe('missing')
  expect(show).toHaveBeenCalledWith(parent)
  const element = new FakeElement()
  draw(first, element)
  expect(element.jumps).toBe(0)
})

test('only the newer of two calls counts, while locating and while waiting', async () => {
  const show = jest.fn()
  let finish: (location: PlaceLocation) => void = () => {}
  const slow = requests.open(first, () => new Promise((resolve) => (finish = resolve)), show)
  const waiting = open(first)
  finish(found)
  await located()
  expect(show).not.toHaveBeenCalled()

  const newest = open(second)
  await located()
  const old = new FakeElement()
  const target = new FakeElement()
  draw(first, old)
  draw(second, target)
  expect(old.jumps).toBe(0)
  expect(target.jumps).toBe(1)
  await expect(Promise.all([slow, waiting, newest])).resolves.toEqual([
    'opened',
    'opened',
    'opened'
  ])
})

test('a request opens the element of its activity, whatever the order of the fields', async () => {
  const element = new FakeElement()
  const activityId = '00000000-0000-4000-8000-000000000005'
  const opened = open({ activityId, turnId, conversationId, kind: 'request' })
  await located()
  draw({ kind: 'activity', conversationId, turnId, activityId }, element)
  await expect(opened).resolves.toBe('opened')
})

test('a place whose area has no exact element yet opens with its tab', async () => {
  const place: Place = {
    kind: 'pullRequest',
    projectId: conversationId,
    workItemId: turnId
  }
  await expect(open(place)).resolves.toBe('opened')
})
