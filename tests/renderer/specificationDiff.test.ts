import assert from 'node:assert/strict'
import test from 'node:test'
import { specificationDiff } from '../../src/renderer/src/components/ideas/specificationDiff.ts'

test('specification comparison distinguishes inserted, deleted, and replaced passages', () => {
  const result = specificationDiff(
    'Keep old color and remove this ending',
    'Keep new color and add that ending'
  )
  assert.deepEqual(result.before, [
    { text: 'Keep', change: 'unchanged' },
    { text: ' old', change: 'edited' },
    { text: ' color and', change: 'unchanged' },
    { text: ' remove this', change: 'edited' },
    { text: ' ending', change: 'unchanged' }
  ])
  assert.deepEqual(result.after, [
    { text: 'Keep', change: 'unchanged' },
    { text: ' new', change: 'edited' },
    { text: ' color and', change: 'unchanged' },
    { text: ' add that', change: 'edited' },
    { text: ' ending', change: 'unchanged' }
  ])
  assert.deepEqual(specificationDiff('Keep this old ending', 'Keep this ending').before[1], {
    text: ' old',
    change: 'removed'
  })
  assert.deepEqual(specificationDiff('Keep this ending', 'Keep this new ending').after[1], {
    text: ' new',
    change: 'added'
  })
})

test('large comparisons preserve both versions without unbounded memory use', () => {
  const before = Array.from({ length: 800 }, (_, index) => `old${index}`).join(' ')
  const after = Array.from({ length: 800 }, (_, index) => `new${index}`).join(' ')
  const result = specificationDiff(before, after)
  assert.equal(result.before.map((part) => part.text).join(''), before)
  assert.equal(result.after.map((part) => part.text).join(''), after)
  assert.equal(result.before[0].change, 'edited')
})
