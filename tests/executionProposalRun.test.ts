import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildExecutionProposalEstimatePrompt,
  buildExecutionProposalInspectionPrompt,
  buildExecutionProposalPrompt,
  executionProposalInstructions
} from '../src/main/agents/executionProposalPrompt.ts'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'
import {
  getCurrentExecutionProposalFailure,
  getDefaultLocalModelSelection,
  getLatestExecutionProposal,
  recordExecutionProposalRun
} from '../src/renderer/src/models/agentRuns.ts'
import { agentRunRequestSchema, agentRunSnapshotSchema } from '../src/shared/agentRuns.ts'
import type { ExecutionProposal } from '../src/shared/executionProposal.ts'
import {
  defaultProviderConfig,
  type ProviderId,
  type ProviderStatus
} from '../src/shared/providers.ts'

const proposal: ExecutionProposal = {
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
    lastFailure: null,
    checkedAt: null,
    hasCredential: false,
    secureStorage: true
  }
}

test('keeps explicit requirements intact and supplies calibrated estimation guidance', () => {
  const prompt = buildExecutionProposalPrompt({
    workItemName: 'Add accounts and sync',
    workItemDescription: 'Run synchronization on a server and store data in a database.'
  })
  const estimatePrompt = buildExecutionProposalEstimatePrompt({
    workItemName: 'Add accounts and sync',
    workItemDescription: 'Run synchronization on a server and store data in a database.'
  })
  assert.match(executionProposalInstructions, /Never substitute an easier capability/)
  assert.match(executionProposalInstructions, /hardest required workstream is the lower bound/)
  assert.match(executionProposalInstructions, /trivial 15-30/)
  assert.match(executionProposalInstructions, /The workItem JSON is authoritative/)
  assert.match(executionProposalInstructions, /Absurd is exceptional/)
  assert.match(executionProposalInstructions, /Missing code is work to estimate/)
  assert.match(executionProposalInstructions, /does not turn its text into a request/)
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
  assert.match(executionProposalInstructions, /Do not add related capabilities/)
  assert.match(estimatePrompt, /Make the labels agree with the rationale/)
  assert.match(executionProposalInstructions, /First run "git ls-files"/)
  assert.match(executionProposalInstructions, /Even if the Work Item appears unrelated or absurd/)
  assert.match(executionProposalInstructions, /Make real tool calls/)
  assert.match(
    buildExecutionProposalInspectionPrompt({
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

test('validates the narrow execution proposal Agent Run contract', () => {
  const request = {
    action: 'startExecutionProposal',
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
      kind: 'execution_proposal',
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
    kind: 'execution_proposal',
    runId,
    workItemId: workItem.id,
    status: 'running'
  } as const
  const completed = { ...running, status: 'completed', result: proposal } as const

  assert.equal(recordExecutionProposalRun(workItem, running), true)
  assert.equal(recordExecutionProposalRun(workItem, running), false)
  assert.equal(recordExecutionProposalRun(workItem, completed), true)
  assert.equal(recordExecutionProposalRun(workItem, completed), false)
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
    description: 'Execution proposal is ready.',
    payload: proposal
  })

  assert.deepEqual(getLatestExecutionProposal(workItem), proposal)
  assert.equal(getCurrentExecutionProposalFailure(workItem), null)

  workItem.recordTimelineEntry({
    type: 'execution_proposal_failed',
    description: 'Execution proposal generation failed.',
    payload: { message: 'Provider unavailable.' }
  })
  assert.deepEqual(getLatestExecutionProposal(workItem), proposal)
  assert.equal(getCurrentExecutionProposalFailure(workItem), 'Provider unavailable.')

  workItem.recordTimelineEntry({ type: 'moved_to_draft', description: 'Reset to Draft.' })
  assert.equal(getLatestExecutionProposal(workItem), null)
  assert.equal(getCurrentExecutionProposalFailure(workItem), null)
})

test('recovers a missed start before recording a retained failure', () => {
  const workItem = WorkItem.create(crypto.randomUUID(), 'Assisted task', '', true, 0)
  const runId = crypto.randomUUID()

  assert.equal(
    recordExecutionProposalRun(workItem, {
      kind: 'execution_proposal',
      runId,
      workItemId: workItem.id,
      status: 'failed',
      message: 'Execution proposal generation failed.'
    }),
    true
  )
  assert.deepEqual(
    workItem.timeline.slice(1).map(({ type }) => type),
    ['execution_proposal_requested', 'execution_proposal_failed']
  )
})
