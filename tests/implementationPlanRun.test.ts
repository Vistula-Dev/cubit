import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runCodexImplementationPlan } from '../src/main/agents/CodexImplementationPlan.ts'
import {
  buildImplementationPlanInspectionPrompt,
  buildImplementationPlanPrompt,
  implementationPlanInstructions
} from '../src/main/agents/implementationPlanPrompt.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { agentRunRequestSchema, implementationPlanRunEntries } from '../src/shared/agentRuns.ts'
import { implementationPlanSections } from '../src/shared/implementationPlan.ts'
import type { ExecutionProposal } from '../src/shared/executionProposal.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntry
} from '../src/shared/workItemTimeline.ts'

const proposal: ExecutionProposal = {
  difficulty: 'medium',
  modelCategory: 'balanced',
  reasoningEffort: 'medium',
  rationale: 'The change crosses a few related application boundaries.',
  uncertainty: 'low',
  missingContext: '',
  executionLimits: { wallClockMinutes: 90 }
}
const previousPlan = '# Previous plan\n\nKeep this context.'
const rejectionComment = 'Add a migration step.'
const plan = implementationPlanSections.map((section) => `## ${section}\n`).join('\n')

const fakeServer = String.raw`
  const readline = require('node:readline').createInterface({ input: process.stdin });
  const send = value => process.stdout.write(JSON.stringify(value) + '\n');
  let turn = 0;
  readline.on('line', line => {
    const message = JSON.parse(line);
    if (message.method === 'thread/start') {
      const valid = message.params.cwd === process.cwd() &&
        message.params.sandbox === 'read-only' &&
        message.params.approvalPolicy === 'on-request' &&
        message.params.ephemeral === true &&
        message.params.model === 'online-model' &&
        message.params.modelProvider === 'openai' &&
        message.params.threadSource === 'ai-agile-implementation-plan' &&
        message.params.config.project_doc_max_bytes === 0 &&
        message.params.config.model_providers === undefined &&
        message.params.developerInstructions.includes('free Markdown, not JSON') &&
        message.params.developerInstructions.includes('## Validation strategy');
      return send(valid
        ? { id: message.id, result: { thread: { id: 'thread-1' } } }
        : { id: message.id, error: { code: -1, message: 'invalid thread' } });
    }
    if (message.method === 'turn/start') {
      turn++;
      const turnId = 'turn-' + turn;
      const text = message.params.input[0].text;
      const metadata = message.params.responsesapiClientMetadata;
      const valid = message.params.threadId === 'thread-1' &&
        message.params.effort === 'high' &&
        metadata?.agent_run_id === 'run-1' &&
        metadata?.work_item_id === 'work-item-1' &&
        metadata?.purpose === 'implementation_plan';
      if (!valid) return send({ id: message.id, error: { code: -2, message: 'invalid turn' } });
      send({ id: message.id, result: { turn: { id: turnId, status: 'inProgress' } } });
      if (turn === 1) {
        if (!text.startsWith('Inspection turn.') || message.params.outputSchema)
          return send({ method: 'turn/completed', params: {
            threadId: 'thread-1', turn: { id: turnId, status: 'failed' }
          }});
        send({ method: 'item/completed', params: {
          threadId: 'thread-1', turnId, item: {
            id: 'list', type: 'commandExecution', command: 'git ls-files', cwd: process.cwd(),
            status: 'completed', commandActions: [{ type: 'unknown', command: 'git ls-files' }]
          }
        }});
        send({ method: 'item/completed', params: {
          threadId: 'thread-1', turnId, item: {
            id: 'read', type: 'commandExecution', command: 'cat README.md', cwd: process.cwd(),
            status: 'completed', commandActions: [{ type: 'unknown', command: 'cat README.md' }]
          }
        }});
      } else {
        if (!text.startsWith('Plan turn.') || message.params.outputSchema)
          return send({ method: 'turn/completed', params: {
            threadId: 'thread-1', turn: { id: turnId, status: 'failed' }
          }});
        send({ method: 'item/completed', params: {
          threadId: 'thread-1', turnId, item: {
            id: 'plan', type: 'agentMessage', text: ${JSON.stringify(plan)}
          }
        }});
      }
      return send({ method: 'turn/completed', params: {
        threadId: 'thread-1', turn: { id: turnId, status: 'completed' }
      }});
    }
    if (message.method === 'thread/unsubscribe') send({ id: message.id, result: {} });
  });
`

const promptInput = {
  executionProposal: proposal,
  previousPlan,
  rejectionComment,
  workItemDescription: 'Add Implementation Plans.',
  workItemName: 'Plan implementation'
}

test('guides a free-Markdown plan and scoped correction', () => {
  for (const section of implementationPlanSections)
    assert.match(implementationPlanInstructions, new RegExp(`## ${section}`))
  assert.match(implementationPlanInstructions, /omit every other section/)
  assert.match(implementationPlanInstructions, /Preserve unrelated content/)
  assert.match(buildImplementationPlanInspectionPrompt(promptInput), /^Inspection turn\./)
  const resultPrompt = buildImplementationPlanPrompt(promptInput)
  assert.match(resultPrompt, /"previousPlan"/)
  assert.match(resultPrompt, /Add a migration step/)
})

test('validates Plan requests and records each run transition once', () => {
  const runId = crypto.randomUUID()
  const workItemId = crypto.randomUUID()
  const request = {
    action: 'startImplementationPlan',
    runId,
    workItemId,
    target: { providerId: 'codex', modelId: 'gpt-5', effort: 'high' }
  }
  assert.equal(agentRunRequestSchema.safeParse(request).success, true)
  assert.equal(
    agentRunRequestSchema.safeParse({ ...request, executionProposal: proposal }).success,
    false
  )

  const workItem = {
    assistanceMode: true,
    id: workItemId,
    timeline: [] as WorkItemTimelineEntry[]
  }
  const running = { kind: 'implementation_plan', runId, workItemId, status: 'running' } as const
  const completed = { ...running, status: 'completed', result: plan.trim() } as const
  for (const snapshot of [running, running, completed, completed])
    workItem.timeline.push(
      ...implementationPlanRunEntries(workItem, snapshot).map((entry) =>
        createWorkItemTimelineEntry(entry)
      )
    )
  assert.deepEqual(
    workItem.timeline.map(({ type }) => type),
    ['implementation_plan_requested', 'implementation_plan_ready']
  )
})

test('generates a plan through an online Codex model with read-only repository tools', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'ai-agile-codex-plan-'))
  const child = new OwnedProcess(
    process.execPath,
    ['-e', fakeServer],
    process.env,
    repository,
    true,
    () => {}
  )
  try {
    const result = await runCodexImplementationPlan(
      child,
      {
        ...promptInput,
        cwd: repository,
        effort: 'high',
        model: 'online-model',
        provider: 'codex',
        runId: 'run-1',
        workItemId: 'work-item-1'
      },
      new AbortController().signal
    )

    assert.equal(result.plan, plan.trim())
    assert.deepEqual(
      result.toolCalls.flatMap(({ commandActions }) => commandActions.map(({ type }) => type)),
      ['unknown', 'unknown']
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})
