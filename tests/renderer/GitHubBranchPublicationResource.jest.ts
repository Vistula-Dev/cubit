import { GitHubBranchPublicationResource } from '../../src/renderer/src/integrations/github/GitHubBranchPublicationResource'
import type { GitHubBranchPublicationStatus } from '../../src/shared/integrations/github/contracts'
import { defaultSettings, settingsPatchSchema } from '../../src/shared/settings'

const request = jest.fn()
let pushEnded: () => void
let pushesChanged: (pushes: unknown[]) => void
const publication: GitHubBranchPublicationStatus = {
  state: 'unpublished',
  branch: 'cubit/task',
  localCommit: 'a'.repeat(40),
  ahead: null,
  behind: null,
  acceptedCommit: null,
  latestVersion: null,
  stagedOnly: false,
  changedFiles: null,
  remoteCommit: null
}

beforeEach(() => {
  jest.useFakeTimers()
  request.mockReset().mockResolvedValue({ ok: true, publication })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        integrations: {
          github: {
            request,
            onChanged: (listener: () => void) => {
              pushEnded = listener
              return jest.fn()
            },
            onPushesChanged: (listener: typeof pushesChanged) => {
              pushesChanged = listener
              return jest.fn()
            }
          }
        }
      },
      addEventListener: jest.fn(),
      removeEventListener: jest.fn()
    }
  })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      visibilityState: 'visible',
      addEventListener: jest.fn(),
      removeEventListener: jest.fn()
    }
  })
})

afterEach(() => {
  jest.useRealTimers()
  Reflect.deleteProperty(globalThis, 'window')
  Reflect.deleteProperty(globalThis, 'document')
})

test('shared subscribers use one branch read and timer, and release polling after the last unsubscribe', async () => {
  const resource = new GitHubBranchPublicationResource('project', 'task')
  const first = jest.fn(),
    second = jest.fn()
  const unsubscribeFirst = resource.subscribe(first)
  const unsubscribeSecond = resource.subscribe(second)
  await Promise.all([resource.refresh(), resource.refresh()])
  expect(request).toHaveBeenCalledTimes(1)
  expect(jest.getTimerCount()).toBe(1)
  expect(first).toHaveBeenCalledTimes(1)
  expect(second).toHaveBeenCalledTimes(1)
  expect(resource.getSnapshot().publication).toEqual(publication)
  unsubscribeFirst()
  expect(jest.getTimerCount()).toBe(1)
  unsubscribeSecond()
  expect(jest.getTimerCount()).toBe(0)
  expect(window.removeEventListener).toHaveBeenCalledWith('focus', expect.any(Function))
  expect(document.removeEventListener).toHaveBeenCalledWith(
    'visibilitychange',
    expect.any(Function)
  )
})

test('a push that ends during a read is followed by a new read', async () => {
  const running = Promise.withResolvers<unknown>()
  request.mockReturnValueOnce(running.promise)
  const resource = new GitHubBranchPublicationResource('project', 'task')
  const unsubscribe = resource.subscribe(jest.fn())
  pushEnded()
  running.resolve({ ok: true, publication: { ...publication, state: 'publishing' } })
  await resource.refresh()
  expect(request).toHaveBeenCalledTimes(2)
  expect(resource.getSnapshot().publication).toEqual(publication)
  unsubscribe()
})

test('the branch is read again only when the push of its Work Item changes', async () => {
  const resource = new GitHubBranchPublicationResource('project', 'task')
  const unsubscribe = resource.subscribe(jest.fn())
  await resource.refresh()
  const push = { workItemId: 'task', step: null, receipt: { state: 'confirmed' } }
  pushesChanged([push])
  await resource.refresh()
  pushesChanged([push, { ...push, workItemId: 'other' }])
  expect(request).toHaveBeenCalledTimes(2)
  unsubscribe()
})

test('an unavailable status becomes unknown, and cannot be mistaken for an unpublished branch', async () => {
  const resource = new GitHubBranchPublicationResource('project', 'task')
  await resource.refresh()
  request.mockRejectedValueOnce(new Error('Offline'))
  await resource.refresh()
  expect(resource.getSnapshot()).toMatchObject({
    publication: { state: 'unknown', branch: 'cubit/task' },
    error: expect.stringContaining('Refresh')
  })
})

test('automatic branch publication defaults on and can be disabled through the shared preference', () => {
  expect(defaultSettings['github.autoPublishBranches']).toBe(true)
  expect(settingsPatchSchema.parse({ 'github.autoPublishBranches': false })).toEqual({
    'github.autoPublishBranches': false
  })
})
