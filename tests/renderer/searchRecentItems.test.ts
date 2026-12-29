import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addRecentItem,
  parseRecentItems,
  recentItemFromTabContent,
  type RecentItemEntry
} from '../../src/renderer/src/components/sidebar/search/useRecentItems.ts'

test('recentItemFromTabContent maps searchable entities and ignores other tabs', () => {
  assert.deepEqual(recentItemFromTabContent({ kind: 'project', entityId: 'p1' }), {
    kind: 'Project',
    id: 'p1'
  })
  assert.deepEqual(recentItemFromTabContent({ kind: 'workItem', entityId: 'w1' }), {
    kind: 'Work Item',
    id: 'w1'
  })
  assert.deepEqual(recentItemFromTabContent({ kind: 'idea', entityId: 'i1' }), {
    kind: 'Idea',
    id: 'i1'
  })
  assert.deepEqual(
    recentItemFromTabContent({ kind: 'conversation', entityId: 'c1', projectId: 'p1' }),
    { kind: 'Conversation', id: 'c1' }
  )
  assert.equal(
    recentItemFromTabContent({ kind: 'conversation', entityId: null, projectId: 'p1' }),
    null
  )
  assert.equal(recentItemFromTabContent({ kind: 'inbox' }), null)
  assert.equal(recentItemFromTabContent({ kind: 'ideas', entityId: 'all' }), null)
  assert.equal(recentItemFromTabContent({ kind: 'projectEditor', entityId: 'p1' }), null)
  assert.equal(recentItemFromTabContent({ kind: 'supporting', entityId: 's1' }), null)
})

test('addRecentItem places newest opens first, deduplicates reopens, and caps length', () => {
  let list: RecentItemEntry[] = []
  list = addRecentItem(list, { kind: 'Project', id: 'p1' }, 3)
  list = addRecentItem(list, { kind: 'Work Item', id: 'w1' }, 3)
  list = addRecentItem(list, { kind: 'Idea', id: 'i1' }, 3)
  assert.deepEqual(list, [
    { kind: 'Idea', id: 'i1' },
    { kind: 'Work Item', id: 'w1' },
    { kind: 'Project', id: 'p1' }
  ])
  list = addRecentItem(list, { kind: 'Project', id: 'p1' }, 3)
  assert.deepEqual(list, [
    { kind: 'Project', id: 'p1' },
    { kind: 'Idea', id: 'i1' },
    { kind: 'Work Item', id: 'w1' }
  ])
  list = addRecentItem(list, { kind: 'Conversation', id: 'c1' }, 3)
  assert.deepEqual(list, [
    { kind: 'Conversation', id: 'c1' },
    { kind: 'Project', id: 'p1' },
    { kind: 'Idea', id: 'i1' }
  ])
})

test('parseRecentItems restores valid entries, drops malformed ones, and deduplicates', () => {
  assert.deepEqual(parseRecentItems(null), [])
  assert.deepEqual(parseRecentItems('not json'), [])
  assert.deepEqual(parseRecentItems('{"not":"an array"}'), [])
  assert.deepEqual(
    parseRecentItems(
      JSON.stringify([
        { kind: 'Project', id: 'p1' },
        { kind: 'Unknown', id: 'x1' },
        { kind: 'Idea', id: 'i1' },
        { kind: 'Project', id: 'p1' },
        { kind: 'Conversation', id: '' },
        null
      ])
    ),
    [
      { kind: 'Project', id: 'p1' },
      { kind: 'Idea', id: 'i1' }
    ]
  )
})
