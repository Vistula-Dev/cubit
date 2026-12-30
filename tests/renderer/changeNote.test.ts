import assert from 'node:assert/strict'
import test from 'node:test'
import { changeNote } from '../../src/renderer/src/components/ideas/comparison/changeNote.ts'
import type { SpecificationRecordChange } from '../../src/shared/ideas/specificationChangeList.ts'

const question = { type: 'question' as const, id: 'q' }
const requirement = { type: 'requirement' as const, id: 'r14', number: 14 }
const removed: SpecificationRecordChange = {
  kind: 'removed',
  record: requirement,
  field: 'record',
  before: 'Old',
  after: null
}

test('notes name what marked text does not show', () => {
  const edited = { kind: 'edited' as const, record: question }
  const cases: [SpecificationRecordChange, string | null][] = [
    [{ ...edited, field: 'answer', before: 'Disk', after: null }, 'Reopened'],
    [{ ...edited, field: 'answer', before: null, after: 'Disk' }, 'Answered'],
    [{ ...edited, field: 'blocking', before: false, after: true }, 'Now blocking'],
    [{ ...edited, field: 'text', before: 'Old', after: 'New' }, null],
    [{ ...removed, record: { type: 'decision', id: 'd' } }, 'Withdrawn'],
    [removed, null],
    [
      { kind: 'moved', record: requirement, field: 'position', before: 4, after: 1 },
      'Moved from position 4'
    ],
    [
      {
        ...removed,
        relation: {
          kind: 'split',
          successors: [
            { id: 'r21', number: 21 },
            { id: 'r22', number: 22 }
          ]
        }
      },
      'Split into R-021 and R-022'
    ],
    [
      {
        kind: 'moved',
        record: { type: 'criterion', id: 'a', number: 1 },
        field: 'requirement',
        before: { id: 'r14', number: 14 },
        after: { id: 'r21', number: 21 }
      },
      'Moved from R-014'
    ]
  ]
  for (const [change, note] of cases) assert.equal(changeNote(change), note)
})
