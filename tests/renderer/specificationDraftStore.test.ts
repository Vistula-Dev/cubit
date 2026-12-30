import { strict as assert } from 'node:assert'
import test from 'node:test'
import { SpecificationDraftStore } from '../../src/renderer/src/components/ideas/SpecificationDraftStore.ts'

function record(number: number): { id: string; number: number } {
  return { id: `${number}`.repeat(8) + '-1111-4111-8111-111111111111', number }
}

test('typing settles after a pause, and only the edited record is replaced', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = new SpecificationDraftStore()
  store.addRequirement(record(1), record(1))
  store.addRequirement(record(2), record(2))
  store.settle()
  const [first, second] = store.getValue().requirements
  store.setCriterion(record(2).id, record(2).id, { text: 'Half a sen' })
  t.mock.timers.tick(299)
  store.setField('problem', 'S')
  t.mock.timers.tick(299)
  assert.equal(store.isTyping(), true)
  assert.equal(store.getSettled().problem, '')
  t.mock.timers.tick(1)
  assert.equal(store.isTyping(), false)
  assert.equal(store.getSettled(), store.getValue())
  assert.equal(store.getValue().requirements[0], first)
  assert.notEqual(store.getValue().requirements[1], second)
  assert.equal(store.getValue().requirements[1].acceptanceCriteria[0].text, 'Half a sen')
})

test('requirements can be reordered and emptied', () => {
  const store = new SpecificationDraftStore()
  for (const number of [1, 2, 3]) store.addRequirement(record(number), record(number))
  store.moveRequirement(record(3).id, 0)
  assert.deepEqual(
    store.getValue().requirements.map(({ number }) => number),
    [3, 1, 2]
  )
  store.removeCriterion(record(3).id, record(3).id)
  assert.deepEqual(store.getValue().requirements[0].acceptanceCriteria, [])
  for (const number of [1, 2, 3]) store.removeRequirement(record(number).id)
  assert.deepEqual(store.getValue().requirements, [])
  store.settle()
})

test('the offered first requirement is not an edit and is offered once', () => {
  const store = new SpecificationDraftStore()
  assert.equal(store.claimFirstRequirement(), true)
  assert.equal(store.claimFirstRequirement(), false)
  store.offerFirstRequirement(record(1), record(1))
  assert.equal(store.isTyping(), false)
  assert.equal(store.getSettled().requirements.length, 1)
  const saved = new SpecificationDraftStore(store.getValue())
  assert.equal(saved.claimFirstRequirement(), false)
})
