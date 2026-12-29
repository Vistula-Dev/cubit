import type { ActiveWork } from '../../src/shared/activeWork'
import { defaultSettings } from '../../src/shared/settings'

const mockSettings = { ...defaultSettings, 'agents.maxConcurrentRuns': 1 }

jest.mock('react', () => ({
  useSyncExternalStore: (subscribe: (listener: () => void) => void, read: () => unknown) => {
    subscribe(() => {})
    return read()
  }
}))
jest.mock('../../src/renderer/src/components/workbench/useSettings', () => ({
  useSettings: () => ({ reply: { settings: mockSettings } })
}))

import {
  useRunCapacity,
  type RunCapacity
} from '../../src/renderer/src/components/activeWork/useActiveWork'

// The test provides React's store hook.
// eslint-disable-next-line react-hooks/rules-of-hooks
const capacity = (): RunCapacity => useRunCapacity()

function work(id: string, usesRunPlace: boolean): ActiveWork {
  return {
    id,
    activity: 'implementing',
    usesRunPlace,
    waiting: false,
    projectId: null,
    workItemId: null,
    ideaId: null,
    conversationId: null,
    providerId: null,
    sessionId: null,
    startedAt: new Date().toISOString()
  }
}

test('capacity follows ended Runs and a changed limit without a new request', async () => {
  let publish!: (list: ActiveWork[]) => void
  const request = jest.fn(async () => ({
    ok: true,
    work: [work('run', true), work('chat', false)]
  }))
  global.window = {
    api: {
      activeWork: {
        request,
        onChanged: (listener: typeof publish) => {
          publish = listener
          return () => {}
        }
      }
    }
  } as unknown as typeof window
  expect(capacity().full).toBe(false)
  await new Promise(setImmediate)
  expect(capacity()).toMatchObject({ full: true, limit: 1, runs: [{ id: 'run' }] })
  mockSettings['agents.maxConcurrentRuns'] = 2
  expect(capacity().full).toBe(false)
  mockSettings['agents.maxConcurrentRuns'] = 1
  publish([work('chat', false)])
  expect(capacity()).toMatchObject({ full: false, runs: [] })
  expect(request).toHaveBeenCalledTimes(1)
})
