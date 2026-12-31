import { watchQuery } from '../../src/renderer/src/utils/watchQuery.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { snapshotStore, sameSnapshot } from '../../src/renderer/src/utils/snapshotStore.ts'
import { providerRequests } from '../../src/renderer/src/components/modelTargets/providerRequests.ts'
import type { ProviderReply, ProviderStatus } from '../../src/shared/providers.ts'

test('subscribers share one read and events win over stale replies', async () => {
  const initial = { reports: [], noticeCount: 0 }
  let emit!: (value: typeof initial) => void
  let reads = 0,
    stops = 0,
    renders = 0
  const store = snapshotStore(
    initial,
    (listener) => {
      emit = listener
      return () => {
        stops++
      }
    },
    async () => {
      reads++
      return initial
    },
    () => initial
  )
  const first = store.subscribe(() => renders++)
  const second = store.subscribe(() => renders++)
  emit({ noticeCount: 1, reports: [] })
  const snapshot = store.getSnapshot()
  emit({ reports: [], noticeCount: 1 })
  await Promise.resolve()
  assert.equal(store.getSnapshot(), snapshot)
  assert.equal(snapshot.noticeCount, 1)
  assert.equal(reads, 1)
  assert.equal(renders, 2)
  first()
  assert.equal(stops, 0)
  second()
  assert.equal(stops, 1)
})
test('hidden and disposed queries stay idle and visible ticks never overlap', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const page = Object.assign(new EventTarget(), { hidden: true })
  const pending = { current: null }
  const response = Promise.withResolvers<string>()
  let reads = 0
  const received: string[] = []
  const stop = watchQuery(
    pending,
    () => {
      reads++
      return response.promise
    },
    (value) => received.push(value),
    3000,
    page
  )
  t.mock.timers.tick(6000)
  assert.equal(reads, 0)
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(6000)
  assert.equal(reads, 1)
  response.resolve('diff')
  await response.promise
  assert.deepEqual(received, ['diff'])
  page.hidden = true
  t.mock.timers.tick(3000)
  assert.equal(reads, 1)
  stop()
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(6000)
  assert.equal(reads, 1)
})

test('compares nested provider changes and unchanged workspace payloads', () => {
  const status = { models: [{ id: 'one' }], busy: false }
  assert.ok(sameSnapshot([status], [structuredClone(status)]))
  assert.ok(!sameSnapshot([status], [{ ...status, models: [{ id: 'two' }] }]))
  assert.ok(sameSnapshot({ ok: true, text: 'diff' }, { text: 'diff', ok: true }))
})
test('refresh shares per provider results, expires and retries failures', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  let calls = 0
  const next = Promise.withResolvers<ProviderReply>()
  const send = providerRequests(() => {
    calls++
    return calls <= 2
      ? next.promise
      : Promise.resolve({ ok: false, error: 'busy', statuses: [], defaultTarget: null })
  })
  const refresh = (): Promise<ProviderReply> => send({ action: 'refresh', id: 'codex' })
  const first = refresh()
  t.mock.timers.tick(10000)
  assert.equal(refresh(), first)
  void send({ action: 'refresh', id: 'claude' })
  assert.equal(calls, 2)
  next.resolve({
    ok: true,
    statuses: [{ id: 'codex', available: true } as ProviderStatus],
    defaultTarget: null
  })
  await first
  assert.equal(refresh(), first)
  t.mock.timers.tick(5000)
  assert.equal((await refresh()).ok, false)
  await refresh()
  assert.equal(calls, 4)
  // The shared reply shows no available Claude, so its next refresh checks again.
  await send({ action: 'refresh', id: 'claude' })
  assert.equal(calls, 5)
})
