import assert from 'node:assert/strict'
import test from 'node:test'
import { EntityStore } from '../../src/renderer/src/components/workbench/entityStore.ts'

test('snapshots retain unchanged records and notify only affected IDs', () => {
  const store = new EntityStore<{ id: string; value: number }>()
  store.replace([
    { id: 'a', value: 1 },
    { id: 'b', value: 2 }
  ])
  const before = store.getSnapshot()
  let a = 0
  let b = 0
  store.subscribeId('a', () => a++)
  store.subscribeId('b', () => b++)
  store.replace([
    { id: 'a', value: 1 },
    { id: 'b', value: 3 }
  ])
  assert.equal(store.get('a'), before[0])
  assert.notEqual(store.get('b'), before[1])
  assert.equal(a, 0)
  assert.equal(b, 1)
  const after = store.getSnapshot()
  store.replace([
    { id: 'a', value: 1 },
    { id: 'b', value: 3 }
  ])
  assert.equal(store.getSnapshot(), after)
  store.replace([{ id: 'b', value: 3 }])
  assert.equal(a, 1)
})
