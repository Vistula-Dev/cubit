import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { mapConcurrently } from '../../src/main/mapConcurrently.ts'

test('mapConcurrently keeps the order of its items and never exceeds the limit', async () => {
  let running = 0
  let most = 0
  const results = await mapConcurrently([5, 1, 4, 2, 3], 2, async (item) => {
    most = Math.max(most, ++running)
    await delay(item * 2)
    running--
    return item * 10
  })
  assert.deepEqual(results, [50, 10, 40, 20, 30])
  assert.equal(most, 2)
  assert.deepEqual(await mapConcurrently([], 2, async (item) => item), [])
})

test('mapConcurrently starts no further items after a failure', async () => {
  const started: number[] = []
  await assert.rejects(
    mapConcurrently([1, 2, 3, 4, 5, 6], 2, async (item) => {
      started.push(item)
      await delay(item === 1 ? 1 : 10)
      if (item === 1) throw new Error('refused')
    }),
    /refused/
  )
  await delay(30)
  assert.deepEqual(started, [1, 2])
})
