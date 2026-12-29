import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BUTTON_SWAP_GUARD_MS,
  DraftPresence,
  isWithinSwapGuard
} from '../../src/renderer/src/components/conversations/composer/sendButtonGuard.ts'

test('Send/Stop swap guard ignores rapid clicks immediately after mode changes', () => {
  assert.equal(isWithinSwapGuard(1000, 1000), true)
  assert.equal(isWithinSwapGuard(1000, 1000 + BUTTON_SWAP_GUARD_MS - 1), true)
  assert.equal(isWithinSwapGuard(1000, 1000 + BUTTON_SWAP_GUARD_MS), false)
  assert.equal(isWithinSwapGuard(-Infinity, 1000), false)
})

test('DraftPresence notifies subscribers only when empty state flips', () => {
  const presence = new DraftPresence(false)
  let notifications = 0
  const unsubscribe = presence.subscribe(() => notifications++)

  assert.equal(presence.getSnapshot(), false)
  presence.set(false)
  assert.equal(notifications, 0)

  presence.set(true)
  assert.equal(presence.getSnapshot(), true)
  assert.equal(notifications, 1)

  presence.set(true)
  assert.equal(notifications, 1)

  presence.set(false)
  assert.equal(presence.getSnapshot(), false)
  assert.equal(notifications, 2)

  unsubscribe()
  presence.set(true)
  assert.equal(notifications, 2)
})
