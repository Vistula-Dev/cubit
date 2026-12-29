import assert from 'node:assert/strict'
import test from 'node:test'
import {
  descriptionDiff,
  listDiff,
  type DraftDiffPart
} from '../../src/renderer/src/integrations/taskSources/draftDiff.ts'

const changed = (parts: DraftDiffPart[]): string[] =>
  parts
    .filter((part) => part.change !== 'unchanged' && part.change !== 'omitted')
    .map((part) => part.text.trim())

test('lists highlight only added and removed items', () => {
  assert.deepEqual(changed(listDiff('Alex', 'Alex, Pat').after), [', Pat'])
  assert.deepEqual(changed(listDiff('Alex, Pat', 'Pat').before), ['Alex,'])
})

test('distant description edits stay separate and unchanged sections are omitted', () => {
  const middle = Array.from({ length: 200 }, (_, index) => `Unchanged line number ${index}.`)
  const before = ['The old opening.', ...middle, 'The old ending.'].join('\n')
  const after = ['The new opening.', ...middle, 'The new ending.'].join('\n')
  const result = descriptionDiff(before, after)
  assert.deepEqual(changed(result.before), ['old', 'old'])
  assert.deepEqual(changed(result.after), ['new', 'new'])
  assert.equal(result.after.filter((part) => part.change === 'omitted').length, 1)
  assert.ok(result.after.map((part) => part.text).join('').length < 300)
})

test('short descriptions are shown in full', () => {
  const result = descriptionDiff('Keep this.\nDrop this.', 'Keep this.')
  assert.equal(result.after.map((part) => part.text).join(''), 'Keep this.')
  assert.ok(result.before.every((part) => part.change !== 'omitted'))
})
