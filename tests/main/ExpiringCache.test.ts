import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ExpiringCache } from '../../src/main/ExpiringCache.ts'

test('a value is shared until it expires or is dropped', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const cache = new ExpiringCache<number>(1000)
  let loads = 0
  const read = (key = 'a'): Promise<number> => cache.get(key, async () => ++loads)
  assert.deepEqual(await Promise.all([read(), read()]), [1, 1])
  assert.equal(await read('b'), 2)
  t.mock.timers.tick(999)
  assert.equal(await read(), 1)
  t.mock.timers.tick(1)
  assert.equal(await read(), 3)
  cache.delete('a')
  assert.equal(await read(), 4)
  cache.clear()
  assert.equal(await read(), 5)
})

test('a failure is not kept, and a late one does not drop a newer value', async () => {
  const cache = new ExpiringCache<string>(1000)
  await assert.rejects(
    cache.get('a', async () => {
      throw new Error('offline')
    }),
    /offline/
  )
  assert.equal(await cache.get('a', async () => 'online'), 'online')

  let fail!: (error: Error) => void
  const slow = cache.get('b', () => new Promise((_resolve, reject) => (fail = reject)))
  cache.delete('b')
  await cache.get('b', async () => 'newer')
  fail(new Error('late'))
  await assert.rejects(slow, /late/)
  assert.equal(await cache.get('b', async () => 'unexpected'), 'newer')
})
