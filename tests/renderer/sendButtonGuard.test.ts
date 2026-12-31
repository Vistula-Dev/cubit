import assert from 'node:assert/strict'
import test from 'node:test'
import { DraftShapeStore } from '../../src/renderer/src/components/conversations/composer/sendButtonGuard.ts'

test('DraftShapeStore notifies subscribers only when the shape changes', () => {
  const store = new DraftShapeStore({ hasText: false, severalLines: false })
  let notifications = 0
  const unsubscribe = store.subscribe(() => notifications++)

  store.set({ hasText: false, severalLines: false })
  assert.equal(notifications, 0)

  store.set({ hasText: true, severalLines: false })
  assert.deepEqual(store.getSnapshot(), { hasText: true, severalLines: false })
  assert.equal(notifications, 1)

  const before = store.getSnapshot()
  store.set({ hasText: true, severalLines: false })
  assert.equal(store.getSnapshot(), before)
  assert.equal(notifications, 1)

  store.set({ hasText: true, severalLines: true })
  assert.deepEqual(store.getSnapshot(), { hasText: true, severalLines: true })
  assert.equal(notifications, 2)

  unsubscribe()
  store.set({ hasText: false, severalLines: false })
  assert.equal(notifications, 2)
})
