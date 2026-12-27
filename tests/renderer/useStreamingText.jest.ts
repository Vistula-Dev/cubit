const mockStates: unknown[] = []
const mockRefs: { current: unknown }[] = []
const mockEffects: (() => void | (() => void))[] = []
let mockStateIndex = 0
let mockRefIndex = 0
let mockMounting = true
let mockCommits = 0

jest.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = mockStateIndex++
    if (mockMounting) mockStates[index] = initial
    return [
      mockStates[index],
      (value: unknown) => {
        mockStates[index] = value
        mockCommits++
      }
    ]
  },
  useRef: (initial: unknown) => {
    const index = mockRefIndex++
    if (mockMounting) mockRefs[index] = { current: initial }
    return mockRefs[index]
  },
  useEffect: (effect: () => void | (() => void)) => {
    if (mockMounting) mockEffects.push(effect)
  }
}))

import type { ConversationStreamEvent, ConversationTurn } from '../../src/shared/conversations'
import { useStreamingText } from '../../src/renderer/src/utils/useStreamingText'

const turn = { id: 'turn', status: 'active', assistantText: '' } as ConversationTurn
let onStream: (event: ConversationStreamEvent) => void
let frames: Map<number, FrameRequestCallback>
let nextFrame: number
let cleanups: (() => void)[]

function render(): string {
  mockStateIndex = 0
  mockRefIndex = 0
  // The test harness provides mocked React hook state.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const text = useStreamingText('conversation', turn, 0)
  if (mockMounting) {
    mockMounting = false
    cleanups = mockEffects.map((effect) => effect()).filter((value): value is () => void => !!value)
  }
  return text
}

beforeEach(() => {
  mockStates.length = 0
  mockRefs.length = 0
  mockEffects.length = 0
  mockMounting = true
  mockCommits = 0
  frames = new Map()
  nextFrame = 0
  Object.assign(globalThis, {
    window: {
      api: {
        conversations: {
          onStream: (listener: typeof onStream) => {
            onStream = listener
            return () => {}
          },
          request: async () => ({ ok: false })
        }
      }
    },
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = ++nextFrame
      frames.set(id, callback)
      return id
    },
    cancelAnimationFrame: (id: number) => frames.delete(id)
  })
})

test('coalesces ordered stream events into one state commit per frame', () => {
  render()
  mockCommits = 0
  for (const [revision, text] of [
    [1, 'a'],
    [2, 'b'],
    [3, 'c']
  ] as const)
    onStream({ conversationId: 'conversation', turnId: 'turn', revision, text, append: true })
  expect(frames.size).toBe(1)
  expect(mockCommits).toBe(0)
  const callback = [...frames.values()][0]
  frames.clear()
  callback(0)
  expect(mockCommits).toBe(1)
  expect(render()).toBe('abc')
  for (const cleanup of cleanups) cleanup()
})
