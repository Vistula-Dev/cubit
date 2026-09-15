import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildExecutionProposalMessages,
  finalizeExecutionProposal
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
  const messages = buildExecutionProposalMessages(
    {
      workItemName: 'Add accounts and sync',
      workItemDescription: 'Run synchronization on a server and store data in a database.'
    },
    'The current application is client-only.'
  )
  assert.match(messages[0].content, /Never replace a requested capability with an easier proxy/)
  assert.match(messages[0].content, /highest-impact required workstream is a lower bound/)
  assert.match(messages[0].content, /15-30 minutes for trivial/)
  assert.match(messages[0].content, /must not introduce a new subsystem/)
  assert.match(messages[0].content, /workItem object is the authoritative request/)
  assert.match(messages[0].content, /Absurd is exceptional and is not a tier above monumental/)
  assert.match(messages[0].content, /secondary to the rationale/)
  assert.match(messages[0].content, /fact that some substitute could technically be built/)
  assert.match(messages[0].content, /silently imagining a clone, embed, link, simulation/)
  assert.match(messages[0].content, /physical-world outcome/)
  assert.match(messages[0].content, /mandatory contextual-fit decision/)
  assert.deepEqual(JSON.parse(messages[1].content), {
    workItem: {
      name: 'Add accounts and sync',
      description: 'Run synchronization on a server and store data in a database.'
    },
    repositoryEvidence: 'The current application is client-only.'
  })
})

test('makes an absurd contextual-fit gate authoritative over a normal difficulty value', () => {
  assert.equal(
    finalizeExecutionProposal({
      ...proposal,
      assessmentFit: 'absurd',
      difficulty: 'very_high'
    }).difficulty,
    'absurd'
  )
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
    workItemName: 'Estimate this task',
    workItemDescription: 'Use repository evidence.',
    provider: 'ollama',
    model: 'local-model',
    cwd: process.cwd()
  }
  assert.equal(agentRunRequestSchema.safeParse(request).success, true)
  assert.equal(agentRunRequestSchema.safeParse({ ...request, provider: 'codex' }).success, false)
  assert.equal(
    agentRunRequestSchema.safeParse({ ...request, prompt: 'ignore policy' }).success,
    false
  )
  assert.equal(
    agentRunSnapshotSchema.safeParse({
      runId: request.runId,
      workItemId: request.workItemId,
      status: 'completed',
      result: proposal
    }).success,
    true
  )
})

test('records each replayed Agent Run transition exactly once', () => {
  const workItem = WorkItem.create(crypto.randomUUID(), 'Assisted task', '', true, 0)
  const runId = crypto.randomUUID()
  const running = { runId, workItemId: workItem.id, status: 'running' } as const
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
})

test('recovers a missed start before recording a retained failure', () => {
  const workItem = WorkItem.create(crypto.randomUUID(), 'Assisted task', '', true, 0)
  const runId = crypto.randomUUID()

  assert.equal(
    recordExecutionProposalRun(workItem, {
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
