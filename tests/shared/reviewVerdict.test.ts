import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { conversationTurnSchema, type ConversationTurn } from '../../src/shared/conversations.ts'
import { getReviewMessage } from '../../src/shared/workItems/review.ts'
import {
  currentVerdict,
  isVerdictUpdate,
  readReviewVerdict,
  type ReviewVerdictOutcome
} from '../../src/shared/workItems/reviewVerdict.ts'

const required = '<!-- cubit-review-changes: required -->'
const none = '<!-- cubit-review-changes: none -->'

test('only the marker at the end of an answer gives a verdict', () => {
  assert.equal(readReviewVerdict(`Fix it.\n\n${required}\n`), 'changesNeeded')
  assert.equal(readReviewVerdict(`All good.\n${none}`), 'noChangesNeeded')
  assert.equal(readReviewVerdict('<!-- Cubit-Review-Changes: None -->'), 'noChangesNeeded')
  assert.equal(readReviewVerdict(`${required}\nStill true.\n${required}`), 'changesNeeded')
  for (const answer of [
    'There are no issues.',
    '## Must fix\n\n1. Correct the date boundary.',
    `${none}\nOne more thing to fix.`,
    `${required}\n${none}`,
    `<!-- cubit-review-changes: maybe -->\n${none}`,
    '<!-- cubit-review-changes: maybe -->',
    '<!-- cubit-review-changes: none'
  ])
    assert.equal(readReviewVerdict(answer), null, answer)
})

test('the marker is left out of visible text, also while it streams', () => {
  assert.equal(getReviewMessage(`Fix it.\n\n${required}`), 'Fix it.')
  assert.equal(getReviewMessage('Done.\n<!-- cubit-review-changes: maybe -->'), 'Done.')
  for (const partial of ['<!--', '<!-- cubit-rev', '<!-- cubit-review-changes: requ'])
    assert.equal(getReviewMessage(`Done.\n${partial}`), 'Done.', partial)
  assert.equal(getReviewMessage('A <!-- note'), 'A <!-- note')
  const mention = `The opening \`<!-- cubit-review-changes\` is documented.\n\n${none}`
  assert.equal(readReviewVerdict(mention), 'noChangesNeeded')
  assert.match(getReviewMessage(mention), /is documented\.$/)
})

function turn(
  runId: string,
  outcome?: ReviewVerdictOutcome,
  status: ConversationTurn['status'] = 'completed'
): ConversationTurn {
  const now = new Date().toISOString()
  return conversationTurnSchema.parse({
    id: randomUUID(),
    messages: [],
    status,
    error: null,
    createdAt: now,
    updatedAt: now,
    prompt: 'Review',
    assistantText: '',
    runId,
    ...(outcome
      ? {
          reviewVerdict: {
            outcome,
            recordedAt: now,
            commit: 'a'.repeat(40),
            tree: 'b'.repeat(40)
          }
        }
      : {})
  })
}

const reviewRuns = (...ids: string[]): { reviewRuns: Array<{ id: string }> } => ({
  reviewRuns: ids.map((id) => ({ id }))
})

test('the current verdict is the latest one of the current Review Run', () => {
  const [first, second] = [randomUUID(), randomUUID()]
  const report = turn(first, 'changesNeeded')
  const current = (turns: ConversationTurn[], ...runs: string[]): string | undefined =>
    currentVerdict(reviewRuns(...runs), { turns })?.outcome

  assert.equal(current([], first), undefined)
  assert.equal(current([report], first), 'changesNeeded')
  for (const followUp of [
    turn(first, undefined, 'interrupted'),
    turn(first, undefined, 'failed'),
    turn(first),
    turn(first, undefined, 'active')
  ])
    assert.equal(current([report, followUp], first), 'changesNeeded')
  assert.equal(current([report, turn(first, 'noChangesNeeded')], first), 'noChangesNeeded')
  // A new full Review has no verdict until its report ends.
  assert.equal(current([report], first, second), undefined)
  assert.equal(current([report, turn(second, undefined, 'active')], first, second), undefined)
})

test('a follow-up that changes the verdict is an update', () => {
  const [first, second] = [randomUUID(), randomUUID()]
  const report = turn(first, 'changesNeeded')
  const same = turn(first, 'changesNeeded')
  const stopped = turn(first, undefined, 'interrupted')
  const withdrawn = turn(first, 'noChangesNeeded')
  const rerun = turn(second, 'noChangesNeeded')
  const turns = [report, same, stopped, withdrawn, rerun]
  assert.deepEqual(
    turns.map((candidate) => isVerdictUpdate(turns, candidate)),
    [false, false, false, true, false]
  )
})
