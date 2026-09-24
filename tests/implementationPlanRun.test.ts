import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runCodexImplementationPlan } from '../src/main/agents/CodexImplementationPlan.ts'
import {
  buildImplementationPlanInspectionPrompt,
  buildImplementationPlanPrompt,
  buildLocalImplementationPlanPrompt,
  implementationPlanInstructions,
  localImplementationPlanQualityIssues
} from '../src/main/agents/implementationPlanPrompt.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { agentRunRequestSchema, implementationPlanRunEntries } from '../src/shared/agentRuns.ts'
import { implementationPlanSections } from '../src/shared/implementationPlan.ts'
import type { ExecutionProposal } from '../src/shared/executionProposal.ts'
import {
  createWorkItemTimelineEntry,
  getLatestImplementationPlanTarget,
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
const detailedLocalPlan = `## Scope
Improve local plan generation and validation while leaving online model prompts and execution unchanged. Broader model evaluation and ranking remain out of scope.

## Relevant code
- \`CodexImplementationPlanInput\` identifies the selected provider and local path.
- \`src/main/agents/CodexImplementationPlan.ts\` selects the local quality flow.

## Implementation steps
1. Update \`implementationPlanPrompt.ts\` so local models receive a complete Markdown scaffold, then verify every required heading appears in the generated prompt.
2. Extend \`CodexReadOnlyRunInput.reviewResult\` to request one full rewrite after a weak draft, and simulate that third turn in the agent-run test.
3. Check the final text with \`localImplementationPlanQualityIssues\` before storing it, then assert invalid local output fails with a bounded explanation.

## Validation strategy
Run the focused agent tests, typecheck, lint, and Prettier checks. Verify that online generation still uses two turns while a weak local draft uses one repair turn.

## Risks
None identified.

## Unresolved questions
None.

## Limitations
- Very small models can still fail after the single repair attempt.

## Assumptions
- Tool-capable local models retain the preceding conversation turns.`

const fakeServer = String.raw`
  const readline = require('node:readline').createInterface({ input: process.stdin });
  const send = value => process.stdout.write(JSON.stringify(value) + '\n');
  let turn = 0;
  let selectedModel;
  readline.on('line', line => {
    const message = JSON.parse(line);
    if (message.method === 'thread/start') {
      const local = message.params.model === 'local-model';
      const providerValid = local
        ? message.params.modelProvider === 'ai_agile_ollama' &&
          message.params.config.model_providers.ai_agile_ollama.base_url === 'http://127.0.0.1:11434/v1' &&
          message.params.config.model_providers.ai_agile_ollama.wire_api === 'responses'
        : message.params.modelProvider === 'openai' &&
          message.params.config.model_providers === undefined;
      const valid = message.params.cwd === process.cwd() &&
        message.params.sandbox === 'read-only' &&
        message.params.approvalPolicy === 'on-request' &&
        message.params.ephemeral === true &&
        ['online-model', 'failing-model', 'local-model'].includes(message.params.model) &&
        providerValid &&
        message.params.threadSource === 'ai-agile-implementation-plan' &&
        message.params.config.project_doc_max_bytes === 0 &&
        message.params.developerInstructions.includes('free Markdown, not JSON') &&
        message.params.developerInstructions.includes('## Validation strategy');
      selectedModel = message.params.model;
      return send(valid
        ? { id: message.id, result: { thread: local
          ? { id: 'thread-1', cwd: process.cwd(), model: selectedModel, modelProvider: 'ai_agile_ollama' }
          : { id: 'thread-1' } } }
        : { id: message.id, error: { code: -1, message: 'invalid thread' } });
    }
    if (message.method === 'turn/start') {
      turn++;
      const turnId = 'turn-' + turn;
      const text = message.params.input[0].text;
      const metadata = message.params.responsesapiClientMetadata;
      const valid = message.params.threadId === 'thread-1' &&
        (selectedModel === 'local-model'
          ? message.params.effort === undefined
          : message.params.effort === 'high') &&
        metadata?.agent_run_id === 'run-1' &&
        metadata?.work_item_id === 'work-item-1' &&
        metadata?.purpose === 'implementation_plan';
      if (!valid) return send({ id: message.id, error: { code: -2, message: 'invalid turn' } });
      if (selectedModel === 'failing-model')
        return send({ id: message.id, result: { turn: {
          id: turnId, status: 'failed', error: { message: 'Selected model rejected the turn.' }
        }}});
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
            id: 'search', type: 'commandExecution', command: 'rg -n ImplementationPlan src', cwd: process.cwd(),
            status: 'completed', commandActions: [{
              type: 'search', command: 'rg -n ImplementationPlan src', path: 'src', query: 'ImplementationPlan'
            }]
          }
        }});
      } else {
        const localDraft = selectedModel === 'local-model' && turn === 2;
        const localReview = selectedModel === 'local-model' && turn === 3;
        const onlinePlan = selectedModel === 'online-model' && turn === 2;
        if ((!localDraft && !localReview && !onlinePlan) ||
            (localDraft && (!text.startsWith('Plan turn.') || !text.includes('special labels are not required'))) ||
            (localReview && (!text.startsWith('Quality pass.') || !text.includes('required level-two heading'))) ||
            (onlinePlan && !text.startsWith('Plan turn.')) || message.params.outputSchema)
          return send({ method: 'turn/completed', params: {
            threadId: 'thread-1', turn: { id: turnId, status: 'failed' }
          }});
        send({ method: 'item/completed', params: {
          threadId: 'thread-1', turnId, item: {
            id: 'plan', type: 'agentMessage', text: localDraft
              ? '## Implementation steps\n1. Change the code.'
              : localReview ? ${JSON.stringify(detailedLocalPlan)} : ${JSON.stringify(plan)}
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
  assert.match(buildLocalImplementationPlanPrompt(promptInput), /special labels are not required/)
  assert.deepEqual(localImplementationPlanQualityIssues(detailedLocalPlan, promptInput), [])
  assert.notDeepEqual(
    localImplementationPlanQualityIssues('## Implementation steps\n1. Code.', promptInput),
    []
  )
})

test('validates Plan requests and records each run transition once', () => {
  const runId = crypto.randomUUID()
  const workItemId = crypto.randomUUID()
  const target = { providerId: 'codex', modelId: 'gpt-5', effort: 'high' } as const
  const request = {
    action: 'startImplementationPlan',
    runId,
    workItemId,
    target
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
      ...implementationPlanRunEntries(workItem, snapshot, target).map((entry) =>
        createWorkItemTimelineEntry(entry)
      )
    )
  assert.deepEqual(
    workItem.timeline.map(({ type }) => type),
    ['implementation_plan_requested', 'implementation_plan_ready']
  )
  assert.deepEqual(getLatestImplementationPlanTarget(workItem.timeline), target)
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
      ['unknown', 'search']
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('repairs a weak local plan once and enforces the local quality floor', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'ai-agile-local-plan-'))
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
        model: 'local-model',
        port: 11434,
        provider: 'ollama',
        runId: 'run-1',
        workItemId: 'work-item-1'
      },
      new AbortController().signal
    )

    assert.equal(result.plan, detailedLocalPlan)
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('preserves a bounded app-server Turn failure', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'ai-agile-codex-plan-failure-'))
  const child = new OwnedProcess(
    process.execPath,
    ['-e', fakeServer],
    process.env,
    repository,
    true,
    () => {}
  )
  try {
    await assert.rejects(
      runCodexImplementationPlan(
        child,
        {
          ...promptInput,
          cwd: repository,
          effort: 'high',
          model: 'failing-model',
          provider: 'codex',
          runId: 'run-1',
          workItemId: 'work-item-1'
        },
        new AbortController().signal
      ),
      /Selected model rejected the turn\./
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})
