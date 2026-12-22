import { strict as assert } from 'node:assert'
import test from 'node:test'
import { difficultyEstimateSchema } from '../../src/shared/workItems/difficultyEstimate.ts'

test('validates the complete difficulty estimate contract', () => {
  const proposal = {
    difficulty: 'medium',
    modelCategory: 'balanced',
    reasoningEffort: 'high',
    rationale: 'The change crosses several existing application boundaries.',
    uncertainty: 'low',
    missingContext: '',
    executionLimits: { wallClockMinutes: 30 }
  }

  assert.equal(difficultyEstimateSchema.safeParse(proposal).success, true)
  assert.equal(
    difficultyEstimateSchema.safeParse({ ...proposal, difficulty: 'absurd' }).success,
    true
  )
  assert.equal(
    difficultyEstimateSchema.safeParse({
      ...proposal,
      difficulty: 'unknown',
      executionLimits: { wallClockMinutes: 0 }
    }).success,
    false
  )
})
