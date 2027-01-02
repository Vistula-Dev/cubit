import assert from 'node:assert/strict'
import test from 'node:test'
import { DraftHistory } from '../../../src/main/drafts/DraftHistory.ts'
import type { JsonValue } from '../../../src/shared/drafts.ts'
import type { HistoryDirection } from '../../../src/shared/liveDrafts.ts'

/** A draft whose fields change the way a user edits them. */
class EditedDraft {
  readonly history = new DraftHistory()
  readonly values: Record<string, JsonValue>
  private now = 0

  constructor(values: Record<string, JsonValue>) {
    this.values = values
  }

  edit(field: string, after: JsonValue, pauseMs = 5000): void {
    this.now += pauseMs
    this.history.record({ field, before: this.values[field], after }, this.now)
    this.values[field] = after
  }

  undo(): void {
    this.apply('undo')
  }

  redo(): void {
    this.apply('redo')
  }

  private apply(direction: HistoryDirection): void {
    const change = this.history.take(direction, this.values)
    if (change) this.values[change.field] = change.value
  }
}

test('undo takes back the newest edit of any field and redo brings it back', () => {
  const draft = new EditedDraft({ name: 'Fix login', description: '' })
  draft.edit('name', 'Fix sign-in')
  draft.edit('description', '<p>Steps</p>')
  draft.undo()
  assert.deepEqual(draft.values, { name: 'Fix sign-in', description: '' })
  draft.undo()
  assert.deepEqual(draft.values, { name: 'Fix login', description: '' })
  assert.deepEqual(draft.history.fields('undo'), [])
  draft.redo()
  draft.redo()
  assert.deepEqual(draft.values, { name: 'Fix sign-in', description: '<p>Steps</p>' })
  assert.deepEqual(draft.history.fields('redo'), [])
})

test('quick typing in one field is one step', () => {
  const draft = new EditedDraft({ name: '' })
  draft.edit('name', 'Fix')
  draft.edit('name', 'Fix the', 300)
  draft.edit('name', 'Fix the login', 300)
  draft.edit('name', 'Fix the login page')
  draft.undo()
  assert.equal(draft.values.name, 'Fix the login')
  draft.undo()
  assert.equal(draft.values.name, '')
})

test('quick edits of two fields stay separate steps', () => {
  const draft = new EditedDraft({ name: '', description: '' })
  draft.edit('name', 'F')
  draft.edit('description', 'D', 10)
  draft.edit('name', 'Fi', 10)
  draft.undo()
  assert.deepEqual(draft.values, { name: 'F', description: 'D' })
})

test('text deleted right after it was typed can be restored', () => {
  const draft = new EditedDraft({ name: '' })
  draft.edit('name', 'A long sentence')
  draft.edit('name', '', 300)
  draft.undo()
  assert.equal(draft.values.name, 'A long sentence')
})

test('a new edit clears redo and never joins the step before an undo', () => {
  const draft = new EditedDraft({ name: '' })
  draft.edit('name', 'One')
  draft.edit('name', 'One two')
  draft.undo()
  draft.edit('name', 'One three', 10)
  assert.deepEqual(draft.history.fields('redo'), [])
  draft.undo()
  assert.equal(draft.values.name, 'One')
})

test('undo never takes back a value that came from elsewhere', () => {
  const draft = new EditedDraft({ name: 'Old', description: '' })
  draft.edit('description', 'Mine')
  draft.edit('name', 'New')
  draft.values.name = 'Renamed by an agent'
  draft.undo()
  assert.deepEqual(draft.values, { name: 'Renamed by an agent', description: '' })
})

test('undo skips fields that cannot be edited now and keeps their steps', () => {
  const draft = new EditedDraft({ name: 'Old', assistanceMode: false })
  draft.edit('name', 'New')
  draft.edit('assistanceMode', true)
  assert.deepEqual(draft.history.take('undo', { name: 'New' }), { field: 'name', value: 'Old' })
  assert.deepEqual(draft.history.fields('undo'), ['assistanceMode'])
})

test('a saved name without its outer spaces still matches its step', () => {
  const draft = new EditedDraft({ name: 'Old' })
  draft.edit('name', 'New ')
  draft.values.name = 'New'
  draft.undo()
  assert.equal(draft.values.name, 'Old')
})
