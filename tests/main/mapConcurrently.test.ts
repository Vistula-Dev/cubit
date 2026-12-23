import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { mapConcurrently } from '../../src/main/mapConcurrently.ts'

test('results keep their order and no more than the limit run at once', async () => {
  let running = 0
  let most = 0
  const doubled = await mapConcurrently([5, 1, 4, 2, 3], 2, async (value) => {
    most = Math.max(most, ++running)
    for (let turn = 0; turn < value; turn++) await setImmediate()
    running--
    return value * 2
  })
  assert.deepEqual(doubled, [10, 2, 8, 4, 6])
  assert.equal(most, 2)
  assert.deepEqual(await mapConcurrently([], 2, async () => 1), [])
})
