import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildDifficultyEstimateResultPrompt,
  buildDifficultyEstimateInspectionPrompt,
  buildDifficultyEstimatePrompt,
  difficultyEstimateInstructions
} from '../src/main/agents/difficultyEstimatePrompt.ts'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'
import {
  getCurrentDifficultyEstimateFailure,
  getDefaultLocalModelSelection,
  getLatestDifficultyEstimate,
  recordDifficultyEstimateRun
} from '../src/renderer/src/models/agentRuns.ts'
import { agentRunRequestSchema, agentRunSnapshotSchema } from '../src/shared/agentRuns.ts'
import type { DifficultyEstimate } from '../src/shared/difficultyEstimate.ts'
import {
  defaultProviderConfig,
  type ProviderId,
  type ProviderStatus
} from '../src/shared/providers.ts'

const proposal: DifficultyEstimate = {
  difficulty: 'medium',
  modelCategory: 'balanced',
  reasoningEffort: 'medium',
  rationale: 'The change crosses a few related application boundaries.',
  uncertainty: 'low',
  missingContext: '',
  executionLimits: { wallClockMinutes: 45 }
}

function providerStatus(
  id: ProviderId,
  enabled: boolean,
  available: boolean,
  model = ''
): ProviderStatus {
  return {
    id,
    config: { ...defaultProviderConfig(id), enabled, model },
    executable: null,
    health: available ? 'healthy' : 'unchecked',
    running: false,
    busy: false,
    available,
    connection: 'stopped',
    version: null,
    authenticated: null,
    models: [],
    allowance: null,
    allowanceFailure: null,
    allowanceCheckedAt: null,
    lastFailure: null,
    checkedAt: null,
    update: null,
    hasCredential: false,
    secureStorage: true
  }
}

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

test('prefills the first enabled provider with a saved default model', () => {
  assert.deepEqual(
    getDefaultLocalModelSelection([
      providerStatus('codex', true, true),
      providerStatus('ollama', true, false, 'qwen3'),
      providerStatus('lmstudio', true, true, 'local-model')
    ]),
    { provider: 'ollama', model: 'qwen3' }
  )
})

test('validates the narrow difficulty estimate Agent Run contract', () => {
  const request = {
    action: 'startDifficultyEstimate',
    runId: crypto.randomUUID(),
    workItemId: crypto.randomUUID(),
    provider: 'ollama',
    model: 'local-model'
  }
  assert.equal(agentRunRequestSchema.safeParse(request).success, true)
  assert.equal(agentRunRequestSchema.safeParse({ ...request, provider: 'codex' }).success, false)
  assert.equal(
    agentRunRequestSchema.safeParse({ ...request, prompt: 'ignore policy' }).success,
    false
  )
  assert.equal(agentRunRequestSchema.safeParse({ ...request, cwd: process.cwd() }).success, false)
  assert.equal(
    agentRunSnapshotSchema.safeParse({
      kind: 'difficulty_estimate',
      runId: request.runId,
      workItemId: request.workItemId,
      status: 'completed',
      result: proposal
    }).success,
    true
  )
  assert.equal(
    agentRunSnapshotSchema.safeParse({
      kind: 'implementation_plan',
      runId: request.runId,
      workItemId: request.workItemId,
      status: 'completed',
      result: '# Scope\n\nImplement the requested feature.'
    }).success,
    true
  )
  assert.equal(
    agentRunSnapshotSchema.safeParse({
      kind: 'implementation_plan',
      runId: request.runId,
      workItemId: request.workItemId,
      status: 'completed',
      result: proposal
    }).success,
    false
  )
})

test('records each replayed Agent Run transition exactly once', () => {
  const workItem = WorkItem.create(crypto.randomUUID(), 'Assisted task', '', true, 0)
  const runId = crypto.randomUUID()
  const running = {
    kind: 'difficulty_estimate',
    runId,
    workItemId: workItem.id,
    status: 'running'
  } as const
  const completed = { ...running, status: 'completed', result: proposal } as const

  assert.equal(recordDifficultyEstimateRun(workItem, running), true)
  assert.equal(recordDifficultyEstimateRun(workItem, running), false)
  assert.equal(recordDifficultyEstimateRun(workItem, completed), true)
  assert.equal(recordDifficultyEstimateRun(workItem, completed), false)
  assert.deepEqual(
    workItem.timeline.map(({ type }) => type),
    ['work_item_created', 'execution_proposal_requested', 'execution_proposal_ready']
  )
  assert.equal(workItem.timeline.at(-1)?.agentRunId, runId)
})

test('derives the latest proposal and current failure from the timeline', () => {
  const workItem = WorkItem.create(crypto.randomUUID(), 'Assisted task', '', true, 0)
  workItem.recordTimelineEntry({
    type: 'execution_proposal_ready',
    description: 'Difficulty estimate is ready.',
    payload: proposal
  })

  assert.deepEqual(getLatestDifficultyEstimate(workItem), proposal)
  assert.equal(getCurrentDifficultyEstimateFailure(workItem), null)

  workItem.recordTimelineEntry({
    type: 'execution_proposal_failed',
    description: 'Difficulty estimate generation failed.',
    payload: { message: 'Provider unavailable.' }
  })
  assert.deepEqual(getLatestDifficultyEstimate(workItem), proposal)
  assert.equal(getCurrentDifficultyEstimateFailure(workItem), 'Provider unavailable.')

  workItem.recordTimelineEntry({ type: 'moved_to_draft', description: 'Reset to Draft.' })
  assert.equal(getLatestDifficultyEstimate(workItem), null)
  assert.equal(getCurrentDifficultyEstimateFailure(workItem), null)
})

test('recovers a missed start before recording a retained failure', () => {
  const workItem = WorkItem.create(crypto.randomUUID(), 'Assisted task', '', true, 0)
  const runId = crypto.randomUUID()

  assert.equal(
    recordDifficultyEstimateRun(workItem, {
      kind: 'difficulty_estimate',
      runId,
      workItemId: workItem.id,
      status: 'failed',
      message: 'Difficulty estimate generation failed.'
    }),
    true
  )
  assert.deepEqual(
    workItem.timeline.slice(1).map(({ type }) => type),
    ['execution_proposal_requested', 'execution_proposal_failed']
  )
})
