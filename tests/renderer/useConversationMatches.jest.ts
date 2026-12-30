const mockStates: unknown[] = []
let mockStateIndex = 0
let mockEffects: { deps: unknown[]; cleanup?: () => void }[] = []
let mockEffectIndex = 0

jest.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = mockStateIndex++
    if (!(index in mockStates)) {
      mockStates[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial
    }
    return [
      mockStates[index],
      (next: unknown) => {
        mockStates[index] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(mockStates[index])
            : next
      }
    ]
  },
  useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
    const index = mockEffectIndex++
    const previous = mockEffects[index]
    const changed =
      !previous ||
      deps.length !== previous.deps.length ||
      deps.some((dep, i) => !Object.is(dep, previous.deps[i]))
    if (changed) {
      previous?.cleanup?.()
      const cleanup = effect()
      mockEffects[index] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
    }
  }
}))

import {
  useConversationMatches,
  type ConversationSearchState
} from '../../src/renderer/src/components/sidebar/search/useConversationMatches'

interface PendingRequest {
  query: string
  fuzzy: boolean
  resolve: (reply: {
    ok: boolean
    matches?: { id: string; snippet?: { text: string; highlighted: boolean }[] }[]
    error?: string
  }) => void
  reject: (error: Error) => void
}

let requests: PendingRequest[] = []

function renderHook(
  query: string,
  fuzzy: boolean,
  enabled: boolean,
  requestVersion = 0
): ConversationSearchState {
  mockStateIndex = 0
  mockEffectIndex = 0
  // The test harness provides mocked React hooks.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useConversationMatches(query, fuzzy, enabled, requestVersion)
}

const flush = (): Promise<void> => Promise.resolve().then(() => undefined)

beforeEach(() => {
  jest.useFakeTimers()
  mockStates.length = 0
  mockEffects.forEach(({ cleanup }) => cleanup?.())
  mockEffects = []
  requests = []
  Object.assign(globalThis, {
    window: {
      api: {
        conversations: {
          request: jest.fn((input: { action: string; query: string; fuzzy: boolean }) => {
            return new Promise((resolve, reject) => {
              requests.push({ query: input.query, fuzzy: input.fuzzy, resolve, reject })
            })
          })
        }
      }
    }
  })
})

afterEach(() => {
  mockEffects.forEach(({ cleanup }) => cleanup?.())
  jest.useRealTimers()
})

test('stays idle when disabled or query is empty', () => {
  expect(renderHook('dark mode', true, false)).toEqual({
    matches: new Map(),
    pending: false,
    error: null
  })
  jest.advanceTimersByTime(500)
  expect(requests).toHaveLength(0)

  expect(renderHook('   ', true, true)).toEqual({
    matches: new Map(),
    pending: false,
    error: null
  })
  jest.advanceTimersByTime(500)
  expect(requests).toHaveLength(0)
})

test('clears previous matches while pending and ignores late replies from an earlier query', async () => {
  const initial = renderHook('dark mode', true, true, 1)
  expect(initial.pending).toBe(true)
  expect(initial.matches.size).toBe(0)

  jest.advanceTimersByTime(100)
  expect(requests).toHaveLength(1)
  expect(requests[0].query).toBe('dark mode')

  // Complete first query
  requests[0].resolve({
    ok: true,
    matches: [{ id: 'c1', snippet: [{ text: 'dark mode', highlighted: true }] }]
  })
  await flush()
  const resolved = renderHook('dark mode', true, true, 1)
  expect(resolved.pending).toBe(false)
  expect(resolved.matches.get('c1')?.snippet?.[0].text).toBe('dark mode')

  // Start second query: old matches must vanish immediately
  const nextPending = renderHook('Fix login', true, true, 2)
  expect(nextPending.pending).toBe(true)
  expect(nextPending.matches.size).toBe(0)

  jest.advanceTimersByTime(100)
  expect(requests).toHaveLength(2)

  // Start third query before second reply returns
  const thirdPending = renderHook('Final query', true, true, 3)
  expect(thirdPending.pending).toBe(true)
  expect(thirdPending.matches.size).toBe(0)

  // Delayed reply for second query arrives late -> must be ignored
  requests[1].resolve({
    ok: true,
    matches: [{ id: 'c2', snippet: [{ text: 'Fix login', highlighted: true }] }]
  })
  await flush()
  const stillPending = renderHook('Final query', true, true, 3)
  expect(stillPending.pending).toBe(true)
  expect(stillPending.matches.size).toBe(0)

  // Third query resolves -> only its matches appear
  jest.advanceTimersByTime(100)
  expect(requests).toHaveLength(3)
  requests[2].resolve({
    ok: true,
    matches: [{ id: 'c3', snippet: [{ text: 'Final query', highlighted: true }] }]
  })
  await flush()
  const finalState = renderHook('Final query', true, true, 3)
  expect(finalState.pending).toBe(false)
  expect([...finalState.matches.keys()]).toEqual(['c3'])
})

test('reports failures from both error replies and rejected promises without staying pending', async () => {
  renderHook('broken', true, true, 1)
  jest.advanceTimersByTime(100)
  requests[0].resolve({ ok: false, error: 'Search index unavailable.' })
  await flush()
  const failedReply = renderHook('broken', true, true, 1)
  expect(failedReply.pending).toBe(false)
  expect(failedReply.error).toBe('Search index unavailable.')
  expect(failedReply.matches.size).toBe(0)

  renderHook('rejected', false, true, 2)
  jest.advanceTimersByTime(100)
  requests[1].reject(new Error('IPC failure'))
  await flush()
  const rejectedReply = renderHook('rejected', false, true, 2)
  expect(rejectedReply.pending).toBe(false)
  expect(rejectedReply.error).toBe('Could not search conversations.')
  expect(rejectedReply.matches.size).toBe(0)

  // Disabling clears the error, and re-enabling with the same query starts pending fresh
  const disabled = renderHook('rejected', false, false, 2)
  expect(disabled).toEqual({ matches: new Map(), pending: false, error: null })

  const reenabled = renderHook('rejected', false, true, 2)
  expect(reenabled).toEqual({ matches: new Map(), pending: true, error: null })
  jest.advanceTimersByTime(100)
  expect(requests).toHaveLength(3)
  requests[2].resolve({
    ok: true,
    matches: [{ id: 'c4', snippet: [{ text: 'rejected', highlighted: true }] }]
  })
  await flush()
  const recovered = renderHook('rejected', false, true, 2)
  expect(recovered.pending).toBe(false)
  expect(recovered.error).toBeNull()
  expect([...recovered.matches.keys()]).toEqual(['c4'])
})
