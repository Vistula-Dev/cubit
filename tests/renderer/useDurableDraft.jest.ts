import { z } from 'zod'
import type {
  Draft,
  DraftReply,
  DraftRequest,
  DraftsAPI,
  DraftsChangedEvent
} from '../../src/shared/drafts'

interface HookSlot {
  value: unknown
}

const hookSlots: HookSlot[] = []
const effectDeps: (readonly unknown[] | undefined)[] = []
const effectCleanups: ((() => void) | undefined)[] = []
const pendingEffects: { index: number; create: () => void | (() => void) }[] = []
let hookIndex = 0
let effectIndex = 0
let renderCount = 0

jest.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = hookIndex++
    if (!hookSlots[index]) {
      hookSlots[index] = { value: typeof initial === 'function' ? initial() : initial }
    }
    return [
      hookSlots[index].value,
      (next: unknown) => {
        hookSlots[index].value = typeof next === 'function' ? next(hookSlots[index].value) : next
        renderCount++
      }
    ]
  },
  useEffect: (create: () => void | (() => void), deps?: readonly unknown[]) => {
    const index = effectIndex++
    const prev = effectDeps[index]
    const changed =
      !prev || !deps || prev.length !== deps.length || deps.some((d, i) => !Object.is(d, prev[i]))
    if (changed) {
      effectDeps[index] = deps
      pendingEffects.push({ index, create })
    }
  },
  useSyncExternalStore: (
    subscribe: (listener: () => void) => () => void,
    getSnapshot: () => unknown
  ) => {
    const index = hookIndex++
    if (!hookSlots[index]) {
      const listener = (): void => {
        renderCount++
      }
      const unsubscribe = subscribe(listener)
      hookSlots[index] = { value: { unsubscribe, listener, subscribe } }
    } else {
      const current = hookSlots[index].value as {
        unsubscribe: () => void
        listener: () => void
        subscribe: (listener: () => void) => () => void
      }
      if (current.subscribe !== subscribe) {
        current.unsubscribe()
        const unsubscribe = subscribe(current.listener)
        hookSlots[index] = { value: { ...current, subscribe, unsubscribe } }
      }
    }
    return getSnapshot()
  }
}))

import {
  useDurableDraft,
  type DurableDraftResult
} from '../../src/renderer/src/components/drafts/useDurableDraft'

const formSchema = z.object({
  title: z.string(),
  description: z.string()
})
type FormValue = z.infer<typeof formSchema>

const emptyForm: FormValue = { title: '', description: '' }

let requests: DraftRequest[]
let requestHandler: (request: DraftRequest) => Promise<DraftReply>
let windowListeners: Map<string, Set<() => void>>
let draftListeners: Set<(event: DraftsChangedEvent) => void>

function resetHarness(handler?: (request: DraftRequest) => Promise<DraftReply>): void {
  for (const cleanup of effectCleanups) cleanup?.()
  for (const slot of hookSlots) {
    const candidate = slot?.value as { unsubscribe?: () => void } | undefined
    candidate?.unsubscribe?.()
  }
  hookSlots.length = 0
  effectDeps.length = 0
  effectCleanups.length = 0
  pendingEffects.length = 0
  renderCount = 0
  requests = []
  windowListeners = new Map()
  draftListeners = new Set()
  requestHandler =
    handler ??
    (async (request) => {
      if (request.action === 'read') return { ok: true, draft: null }
      if (request.action === 'list') return { ok: true, drafts: [] }
      if (request.action === 'save') return { ok: true, draft: request.draft }
      return { ok: true }
    })

  const draftsApi: DraftsAPI = {
    request: (async (request: DraftRequest) => {
      requests.push(request)
      return requestHandler(request)
    }) as DraftsAPI['request'],
    onChanged: (listener) => {
      draftListeners.add(listener)
      return () => {
        draftListeners.delete(listener)
      }
    }
  }

  Object.assign(globalThis, {
    window: {
      api: { drafts: draftsApi },
      addEventListener: (type: string, listener: () => void) => {
        let set = windowListeners.get(type)
        if (!set) {
          set = new Set()
          windowListeners.set(type, set)
        }
        set.add(listener)
      },
      removeEventListener: (type: string, listener: () => void) => {
        windowListeners.get(type)?.delete(listener)
      }
    }
  })
}

function renderHook(
  key = 'workItem:new',
  ownerTitle = 'New Work Item'
): DurableDraftResult<FormValue> {
  hookIndex = 0
  effectIndex = 0
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const result = useDurableDraft(key, formSchema, emptyForm, {
    kind: 'workItem',
    title: ownerTitle
  })
  const toRun = pendingEffects.splice(0)
  for (const { index, create } of toRun) {
    effectCleanups[index]?.()
    const cleanup = create()
    effectCleanups[index] = typeof cleanup === 'function' ? cleanup : undefined
  }
  return result
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  resetHarness()
  jest.useRealTimers()
})

test('restores saved incomplete draft, settles after typing, and saves within 1s while typing continuously', async () => {
  const restoredDraft: Draft = {
    key: 'workItem:new',
    kind: 'workItem',
    title: '',
    value: { title: '', description: 'Restored description without required title' },
    baseRevision: null,
    updatedAt: '2026-06-01T10:00:00.000Z'
  }
  resetHarness(async (request) => {
    if (request.action === 'read') return { ok: true, draft: restoredDraft }
    if (request.action === 'save') return { ok: true, draft: request.draft }
    return { ok: true }
  })

  const first = renderHook()
  expect(first.value).toEqual(emptyForm)
  await flushMicrotasks()

  const afterLoad = renderHook()
  expect(afterLoad.value).toEqual({
    title: '',
    description: 'Restored description without required title'
  })
  expect(afterLoad.state).toBe('saved')

  // Re-rendering with a new inline owner object does not re-read or break callback identity.
  const rerendered = renderHook('workItem:new', 'Updated title')
  expect(rerendered.setValue).toBe(afterLoad.setValue)
  expect(rerendered.clear).toBe(afterLoad.clear)
  expect(requests.filter((r) => r.action === 'read')).toHaveLength(1)

  // Typing updates local value immediately, sets state to saving, and saves after settle (150ms).
  const rendersBeforeEdit = renderCount
  rerendered.setValue({ title: '', description: 'Draft body 1' })
  expect(renderCount).toBe(rendersBeforeEdit + 1)
  expect(renderHook().value).toEqual({ title: '', description: 'Draft body 1' })
  expect(renderHook().state).toBe('saving')
  jest.advanceTimersByTime(100)
  expect(requests.filter((r) => r.action === 'save')).toHaveLength(0)

  jest.advanceTimersByTime(50)
  await flushMicrotasks()
  const saves = requests.filter((r) => r.action === 'save')
  expect(saves).toHaveLength(1)
  expect(saves[0].draft.value).toEqual({ title: '', description: 'Draft body 1' })
  expect(saves[0].expectedUpdatedAt).toBe(restoredDraft.updatedAt)
  expect(renderHook().state).toBe('saved')

  // Continuous typing saves at least once per second (max wait = 1000ms).
  for (let i = 1; i <= 12; i++) {
    renderHook().setValue({ title: '', description: `Continuous ${i}` })
    jest.advanceTimersByTime(100)
    await flushMicrotasks()
  }
  expect(requests.filter((r) => r.action === 'save').length).toBeGreaterThanOrEqual(2)
})

test('clear cancels waiting saves and removes after an in-flight save so the draft never comes back', async () => {
  let resolveSave: ((reply: DraftReply) => void) | undefined
  resetHarness((request) => {
    if (request.action === 'read') return Promise.resolve({ ok: true, draft: null })
    if (request.action === 'save') {
      return new Promise<DraftReply>((resolve) => {
        resolveSave = resolve
      })
    }
    return Promise.resolve({ ok: true })
  })

  renderHook()
  await flushMicrotasks()

  // Case 1: clear while settle timer is still waiting.
  renderHook().setValue({ title: 'Will discard', description: 'Soon' })
  await renderHook().clear()
  jest.advanceTimersByTime(2000)
  await flushMicrotasks()
  expect(requests.filter((r) => r.action === 'save')).toHaveLength(0)
  expect(requests.filter((r) => r.action === 'remove')).toHaveLength(1)
  expect(renderHook().value).toEqual(emptyForm)
  expect(renderHook().state).toBe('saved')

  // Case 2: clear while a save IPC is already in flight.
  renderHook().setValue({ title: 'Submitted form', description: 'In flight' })
  jest.advanceTimersByTime(150)
  await flushMicrotasks()
  expect(requests.filter((r) => r.action === 'save')).toHaveLength(1)

  const clearPromise = renderHook().clear()
  expect(renderHook().value).toEqual(emptyForm)
  expect(renderHook().state).toBe('saved')
  // Remove waits for the in-flight save to finish before removing on disk.
  expect(requests.filter((r) => r.action === 'remove')).toHaveLength(1)

  const inFlightDraft = requests.find((r) => r.action === 'save')!.draft
  resolveSave?.({ ok: true, draft: inFlightDraft })
  await clearPromise
  await flushMicrotasks()

  expect(requests.filter((r) => r.action === 'remove')).toHaveLength(2)
  expect(renderHook().value).toEqual(emptyForm)
  expect(renderHook().state).toBe('saved')
})

test('conflict, early edits before load, and disk-full failures keep the text on screen without silent overwrite', async () => {
  const existingDraft: Draft = {
    key: 'workItem:new',
    kind: 'workItem',
    title: 'From another window',
    value: { title: 'Other window', description: 'Unseen existing edit' },
    baseRevision: null,
    updatedAt: '2026-06-01T10:05:00.000Z'
  }
  let resolveRead: ((reply: DraftReply) => void) | undefined
  let mode: 'conflict' | 'disk-full' = 'conflict'
  resetHarness((request) => {
    if (request.action === 'read') {
      return new Promise<DraftReply>((resolve) => {
        resolveRead = resolve
      })
    }
    if (request.action === 'save') {
      if (mode === 'conflict') {
        return Promise.resolve({
          ok: false,
          conflict: true,
          draft: existingDraft,
          error: 'A newer version of this draft was saved in another window.'
        })
      }
      return Promise.resolve({ ok: false, error: 'ENOSPC: no space left on device' })
    }
    return Promise.resolve({ ok: true })
  })

  renderHook()
  // User edits before initial read completes: must not adopt the unseen draft's updatedAt.
  renderHook().setValue({ title: 'Local edit', description: 'Keep my text' })
  resolveRead?.({ ok: true, draft: existingDraft })
  await flushMicrotasks()

  jest.advanceTimersByTime(150)
  await flushMicrotasks()

  const saves = requests.filter((r) => r.action === 'save')
  expect(saves).toHaveLength(1)
  expect(saves[0].expectedUpdatedAt).toBeNull()

  const afterConflict = renderHook()
  expect(afterConflict.value).toEqual({ title: 'Local edit', description: 'Keep my text' })
  expect(afterConflict.state).toBe('failed')
  expect(afterConflict.conflict).toEqual(existingDraft)

  mode = 'disk-full'
  afterConflict.setValue({ title: 'Local edit 2', description: 'Still keep my text' })
  jest.advanceTimersByTime(150)
  await flushMicrotasks()

  const afterDiskFull = renderHook()
  expect(afterDiskFull.value).toEqual({ title: 'Local edit 2', description: 'Still keep my text' })
  expect(afterDiskFull.state).toBe('failed')
  expect(afterDiskFull.conflict).toBeNull()
})

test('flushes waiting drafts on pagehide and key switch even while initial read is pending', async () => {
  let resolveFirstRead: ((reply: DraftReply) => void) | undefined
  resetHarness((request) => {
    if (request.action === 'read' && request.key === 'form:first') {
      return new Promise<DraftReply>((resolve) => {
        resolveFirstRead = resolve
      })
    }
    if (request.action === 'read') return Promise.resolve({ ok: true, draft: null })
    if (request.action === 'save') return Promise.resolve({ ok: true, draft: request.draft })
    return Promise.resolve({ ok: true })
  })

  renderHook('form:first')
  renderHook('form:first').setValue({
    title: 'Before switch',
    description: 'Pending while reading'
  })
  // Switch key before first read resolves: outgoing edit must still flush.
  renderHook('form:second')
  resolveFirstRead?.({ ok: true, draft: null })
  await flushMicrotasks()

  const savesAfterSwitch = requests.filter((r) => r.action === 'save')
  expect(savesAfterSwitch).toHaveLength(1)
  expect(savesAfterSwitch[0].draft.key).toBe('form:first')
  expect(savesAfterSwitch[0].draft.value).toEqual({
    title: 'Before switch',
    description: 'Pending while reading'
  })

  renderHook('form:second').setValue({ title: 'Before quit', description: 'Unsaved' })
  for (const listener of windowListeners.get('pagehide') ?? []) listener()
  await flushMicrotasks()

  const allSaves = requests.filter((r) => r.action === 'save')
  expect(allSaves).toHaveLength(2)
  expect(allSaves[1].draft.key).toBe('form:second')
  expect(renderHook('form:second').state).toBe('saved')
})

test('syncs drafts written or removed in another window and flushes immediately on demand', async () => {
  let remoteDraft: Draft | null = null
  resetHarness(async (request) => {
    if (request.action === 'read') return { ok: true, draft: remoteDraft }
    if (request.action === 'save') {
      remoteDraft = request.draft
      return { ok: true, draft: request.draft }
    }
    return { ok: true }
  })

  renderHook('idea:q1')
  await flushMicrotasks()
  expect(renderHook('idea:q1').value).toEqual(emptyForm)

  remoteDraft = {
    key: 'idea:q1',
    kind: 'idea',
    title: 'Which format?',
    value: { title: 'Remote', description: 'Written in another window' },
    baseRevision: null,
    updatedAt: '2026-06-01T12:00:00.000Z'
  }
  for (const listener of draftListeners) {
    listener({
      drafts: [
        {
          key: remoteDraft.key,
          kind: remoteDraft.kind,
          title: remoteDraft.title,
          baseRevision: remoteDraft.baseRevision,
          updatedAt: remoteDraft.updatedAt
        }
      ]
    })
  }
  await flushMicrotasks()
  expect(renderHook('idea:q1').value).toEqual({
    title: 'Remote',
    description: 'Written in another window'
  })

  // Flush persists immediately without waiting for the settle debounce.
  renderHook('idea:q1').setValue({ title: 'Local', description: 'Flush now' })
  await renderHook('idea:q1').flush()
  expect(requests.filter((r) => r.action === 'save')).toHaveLength(1)
  expect(renderHook('idea:q1').state).toBe('saved')

  // Subsequent edits from another window sync back once local edits have settled.
  remoteDraft = {
    key: 'idea:q1',
    kind: 'idea',
    title: 'Which format?',
    value: { title: 'Remote 2', description: 'Synced after local flush' },
    baseRevision: null,
    updatedAt: '2026-06-01T12:05:00.000Z'
  }
  for (const listener of draftListeners) {
    listener({
      drafts: [
        {
          key: remoteDraft.key,
          kind: remoteDraft.kind,
          title: remoteDraft.title,
          baseRevision: remoteDraft.baseRevision,
          updatedAt: remoteDraft.updatedAt
        }
      ]
    })
  }
  await flushMicrotasks()
  expect(renderHook('idea:q1').value).toEqual({
    title: 'Remote 2',
    description: 'Synced after local flush'
  })

  // External removal clears the local snapshot once no local edit is pending.
  remoteDraft = null
  for (const listener of draftListeners) listener({ drafts: [] })
  await flushMicrotasks()
  expect(renderHook('idea:q1').value).toEqual(emptyForm)
})
