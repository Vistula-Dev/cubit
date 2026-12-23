import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildDifficultyEstimateResultPrompt,
  buildDifficultyEstimateInspectionPrompt,
  buildDifficultyEstimatePrompt,
  difficultyEstimateInstructions
} from '../../../src/main/conversations/prompts/difficultyEstimatePrompt.ts'

test('keeps explicit requirements intact and supplies calibrated estimation guidance', () => {
  const prompt = buildDifficultyEstimatePrompt({
    workItemName: 'Add accounts and sync',
    workItemDescription: 'Run synchronization on a server and store data in a database.'
  })
  const estimatePrompt = buildDifficultyEstimateResultPrompt({
    workItemName: 'Add accounts and sync',
    workItemDescription: 'Run synchronization on a server and store data in a database.'
  })
  assert.match(difficultyEstimateInstructions, /Never substitute an easier capability/)
  assert.match(difficultyEstimateInstructions, /hardest required workstream is the lower bound/)
  assert.match(difficultyEstimateInstructions, /trivial 15-30/)
  assert.match(difficultyEstimateInstructions, /The workItem JSON is authoritative/)
  assert.match(difficultyEstimateInstructions, /Absurd is exceptional/)
  assert.match(difficultyEstimateInstructions, /Missing code is work to estimate/)
  assert.match(difficultyEstimateInstructions, /does not turn its text into a request/)
  assert.match(estimatePrompt, /title-only request to add a field/)
  assert.match(estimatePrompt, /uncertainty is normally medium/)
  assert.match(estimatePrompt, /realistic interpretations.*authenticated multi-user/)
  assert.match(estimatePrompt, /different systems and effort tiers/)
  assert.match(estimatePrompt, /Do not use high merely because a request is short/)
  assert.match(estimatePrompt, /Familiarity with the feature does not answer product decisions/)
  assert.match(estimatePrompt, /unrelated named product.*difficulty absurd/)
  assert.match(estimatePrompt, /unrelated physical action.*difficulty absurd/)
  assert.match(estimatePrompt, /not as application record data/)
  assert.match(estimatePrompt, /recurring rules with time-zone-aware scheduling/)
  assert.match(difficultyEstimateInstructions, /Do not add related capabilities/)
  assert.match(estimatePrompt, /Make the labels agree with the rationale/)
  assert.match(difficultyEstimateInstructions, /First run "git ls-files"/)
  assert.match(difficultyEstimateInstructions, /Even if the Work Item appears unrelated or absurd/)
  assert.match(difficultyEstimateInstructions, /Make real tool calls/)
  assert.match(
    buildDifficultyEstimateInspectionPrompt({
      workItemName: 'Add accounts and sync',
      workItemDescription: 'Run synchronization on a server and store data in a database.'
    }),
    /^Inspection turn\./
  )
  assert.deepEqual(JSON.parse(prompt), {
    workItem: {
      name: 'Add accounts and sync',
      description: 'Run synchronization on a server and store data in a database.'
    }
  })
})
