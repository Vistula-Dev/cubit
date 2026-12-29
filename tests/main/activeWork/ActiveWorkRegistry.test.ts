import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ActiveWorkRegistry } from '../../../src/main/activeWork/ActiveWorkRegistry.ts'
import type { ActiveWork } from '../../../src/shared/activeWork.ts'

function work(id: string): ActiveWork {
  return {
    id,
    activity: 'answering',
    usesRunPlace: false,
    waiting: false,
    projectId: null,
    workItemId: null,
    ideaId: null,
    conversationId: null,
    providerId: null,
    sessionId: null,
    startedAt: new Date().toISOString()
  }
}

test('the list is read from every source and published only when it changed', () => {
  const published: string[][] = []
  const registry = new ActiveWorkRegistry((list) => published.push(list.map(({ id }) => id)))
  const turns = [work('turn')]
  const pushes = [work('push')]
  registry.addSource(() => turns)
  const remove = registry.addSource(() => pushes)
  assert.deepEqual(
    registry.snapshot().map(({ id }) => id),
    ['turn', 'push']
  )
  registry.changed()
  remove()
  turns[0].waiting = true
  registry.changed()
  turns.pop()
  registry.changed()
  registry.changed()
  assert.deepEqual(published, [['turn'], ['turn', 'push'], ['turn'], ['turn'], []])
})

test('a source that fails hides neither the other sources nor the change', () => {
  const published: ActiveWork[][] = []
  const registry = new ActiveWorkRegistry((list) => published.push(list))
  registry.addSource(() => {
    throw new Error('Broken source.')
  })
  registry.addSource(() => [work('push')])
  assert.equal(registry.snapshot().length, 1)
  assert.equal(published.at(-1)?.length, 1)
})
