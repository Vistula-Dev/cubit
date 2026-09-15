import { strict as assert } from 'node:assert'
import test from 'node:test'
import { executionProposalSchema } from '../src/shared/executionProposal.ts'

test('validates the complete execution proposal contract', () => {
  const proposal = {
    difficulty: 'medium',
    modelCategory: 'balanced',
    reasoningEffort: 'high',
    rationale: 'The change crosses several existing application boundaries.',
    uncertainty: 'low',
    missingContext: '',
    executionLimits: { wallClockMinutes: 30 }
  }

  assert.equal(executionProposalSchema.safeParse(proposal).success, true)
  assert.equal(
    executionProposalSchema.safeParse({ ...proposal, difficulty: 'absurd' }).success,
    true
  )
  assert.equal(
    executionProposalSchema.safeParse({
      ...proposal,
      difficulty: 'unknown',
      executionLimits: { wallClockMinutes: 0 }
    }).success,
    false
  )
})
