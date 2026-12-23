import type { DifficultyEstimate } from '../../../src/shared/workItems/difficultyEstimate.ts'

export const difficultyProposal: DifficultyEstimate = {
  difficulty: 'medium',
  modelCategory: 'balanced',
  reasoningEffort: 'medium',
  rationale: 'The relevant source and tests require coordinated changes.',
  uncertainty: 'low',
  missingContext: '',
  executionLimits: { wallClockMinutes: 90 }
}
