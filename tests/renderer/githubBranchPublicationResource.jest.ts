import { GitHubBranchPublicationResource } from '../../src/renderer/src/integrations/github/GitHubBranchPublicationResource'
import type {
  GitHubBranchPublicationStatus,
  GitHubReply,
  GitHubRequest
} from '../../src/shared/integrations/github/contracts'
import { defaultSettings, settingsPatchSchema } from '../../src/shared/settings'

const request = jest.fn()
const publication: GitHubBranchPublicationStatus = {
  state: 'unpublished',
  branch: 'cubit/task',
  localCommit: 'a'.repeat(40),
  remoteCommit: null
}

function deferredReply(): { promise: Promise<GitHubReply>; resolve: (reply: GitHubReply) => void } {
  let resolve!: (reply: GitHubReply) => void
  const promise = new Promise<GitHubReply>((complete) => {
    resolve = complete
  })
  return { promise, resolve }
}

beforeEach(() => {
  jest.useFakeTimers()
  request.mockReset().mockResolvedValue({ ok: true, publication })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: { integrations: { github: { request, onChanged: () => jest.fn() } } },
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

test('an unavailable status becomes unknown, and cannot be mistaken for an unpublished branch', async () => {
  const resource = new GitHubBranchPublicationResource('project', 'task')
  await resource.refresh()
  request.mockRejectedValueOnce(new Error('Offline'))
  await resource.refresh()
  expect(resource.getSnapshot()).toMatchObject({
    publication: { state: 'unknown', branch: 'cubit/task' },
    error: expect.stringContaining('Refresh')
  })
  const reads = request.mock.calls.length
  await resource.publish()
  expect(request).toHaveBeenCalledTimes(reads)
})

test('publishing is shared, deduplicates clicks, and ignores a stale status read', async () => {
  const resource = new GitHubBranchPublicationResource('project', 'task')
  await resource.refresh()
  const oldRead = deferredReply(),
    push = deferredReply()
  const published = {
    ...publication,
    state: 'published' as const,
    remoteCommit: publication.localCommit
  }
  let statusReads = 0
  request.mockImplementation((input: GitHubRequest) => {
    if (input.action === 'publishBranch') return push.promise
    return ++statusReads === 1
      ? oldRead.promise
      : Promise.resolve({ ok: true, publication: published })
  })
  const reading = resource.refresh()
  const publishing = resource.publish()
  await resource.publish()
  expect(resource.getSnapshot()).toMatchObject({ publication: { state: 'publishing' }, busy: true })
  oldRead.resolve({ ok: true, publication })
  await reading
  expect(resource.getSnapshot().publication?.state).toBe('publishing')
  push.resolve({ ok: true, publication: published })
  await publishing
  expect(resource.getSnapshot()).toMatchObject({ publication: { state: 'published' }, busy: false })
  expect(request.mock.calls.filter(([input]) => input.action === 'publishBranch')).toHaveLength(1)
})

test('automatic branch publication defaults on and can be disabled through the shared preference', () => {
  expect(defaultSettings['github.autoPublishBranches']).toBe(true)
  expect(settingsPatchSchema.parse({ 'github.autoPublishBranches': false })).toEqual({
    'github.autoPublishBranches': false
  })
})
