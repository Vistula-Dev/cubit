import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { runCodexDifficultyEstimate } from '../src/main/agents/CodexDifficultyEstimate.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'

const proposal = {
  difficulty: 'medium',
  modelCategory: 'balanced',
  reasoningEffort: 'medium',
  rationale: 'The relevant source and tests require coordinated changes.',
  uncertainty: 'low',
  missingContext: '',
  executionLimits: { wallClockMinutes: 90 }
}

const fakeServer = String.raw`
  const readline = require('node:readline').createInterface({ input: process.stdin });
  const send = value => process.stdout.write(JSON.stringify(value) + '\n');
  let workItem;
  const requestRead = () => {
    send({ method: 'item/completed', params: {
      threadId: 'thread-1', turnId: 'turn-1', item: {
        id: 'list', type: 'commandExecution', command: 'git ls-files', cwd: process.cwd(),
        status: 'completed', commandActions: [
          { type: 'unknown', command: 'git ls-files' }
        ]
      }
    }});
    send({ id: 'approval-2', method: 'item/commandExecution/requestApproval', params: {
      threadId: 'thread-1', turnId: 'turn-1', itemId: 'read', cwd: process.cwd(),
      commandActions: [{ type: 'unknown', command: 'cat README.md' }]
    }});
  };
  const finishInspection = () => {
    send({ method: 'item/completed', params: {
      threadId: 'thread-1', turnId: 'turn-1', item: {
        id: 'read', type: 'commandExecution', command: 'cat README.md',
        cwd: process.cwd(), status: 'completed', commandActions: [
          { type: 'unknown', command: 'cat README.md' }
        ]
      }
    }});
    send({ method: 'item/completed', params: {
      threadId: 'thread-1', turnId: 'turn-1', item: {
        id: 'inspection', type: 'agentMessage', text: 'Inspected the relevant provider code.'
      }
    }});
    send({ method: 'turn/completed', params: {
      threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' }
    }});
  };
  readline.on('line', line => {
    const message = JSON.parse(line);
    if (message.id === 'approval-escape') {
      if (message.result?.decision === 'accept') return requestRead();
      return send({ method: 'turn/completed', params: {
        threadId: 'thread-1', turn: { id: 'turn-1', status: 'failed' }
      }});
    }
    if (message.id === 'approval-environment') {
      if (message.result?.decision === 'accept') return requestRead();
      return send({ method: 'turn/completed', params: {
        threadId: 'thread-1', turn: { id: 'turn-1', status: 'failed' }
      }});
    }
    if (message.id === 'approval-1') {
      if (message.result?.decision === 'accept' && workItem === 'empty') {
        send({ method: 'item/completed', params: {
          threadId: 'thread-1', turnId: 'turn-1', item: {
            id: 'list', type: 'commandExecution', command: 'git ls-files', cwd: process.cwd(),
            status: 'completed', commandActions: [{ type: 'unknown', command: 'git ls-files' }]
          }
        }});
        return send({ method: 'turn/completed', params: {
          threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' }
        }});
      }
      if (message.result?.decision === 'accept') return requestRead();
      return send({ method: 'turn/completed', params: {
        threadId: 'thread-1', turn: { id: 'turn-1', status: 'failed' }
      }});
    }
    if (message.id === 'approval-2') {
      if (message.result?.decision === 'accept') return finishInspection();
      return send({ method: 'turn/completed', params: {
        threadId: 'thread-1', turn: { id: 'turn-1', status: 'failed' }
      }});
    }
    if (message.method === 'thread/start') {
      const provider = message.params.config?.model_providers?.cubit_ollama;
      const valid = message.params.cwd === process.cwd() &&
        message.params.sandbox === 'read-only' &&
        message.params.approvalPolicy === 'on-request' &&
        message.params.ephemeral === true &&
        message.params.model === 'local-model' &&
        message.params.modelProvider === 'cubit_ollama' &&
        message.params.personality === 'none' &&
        message.params.threadSource === 'cubit-difficulty-estimate' &&
        message.params.baseInstructions === undefined &&
        message.params.developerInstructions.includes('The task has two turns') &&
        message.params.config.project_doc_max_bytes === 0 &&
        provider?.base_url === 'http://127.0.0.1:41234/v1' &&
        provider?.wire_api === 'responses';
      return send(valid
        ? { id: message.id, result: { thread: {
            id: 'thread-1', cwd: process.cwd(), model: 'local-model',
            modelProvider: 'cubit_ollama'
          } } }
        : { id: message.id, error: { code: -1, message: 'invalid thread' } });
    }
    if (message.method === 'turn/start') {
      const text = message.params.input[0].text;
      const metadata = message.params.responsesapiClientMetadata;
      const validMetadata = metadata?.agent_run_id === 'run-1' &&
        metadata?.work_item_id === 'work-item-1' &&
        metadata?.purpose === 'difficulty_estimate';
      if (!validMetadata || message.params.threadId !== 'thread-1')
        return send({ id: message.id, error: { code: -2, message: 'invalid metadata' } });
      if (text.startsWith('Inspection turn.')) {
        workItem = text.includes('Skip repository tools') ? 'skip' :
          text.includes('Escape repository') ? 'escape' :
          text.includes('Read environment') ? 'environment' :
          text.includes('Empty repository') ? 'empty' : 'inspect';
        if (message.params.outputSchema)
          return send({ id: message.id, error: { code: -3, message: 'inspection was constrained' } });
        send({ id: message.id, result: { turn: { id: 'turn-1', status: 'inProgress' } } });
        if (workItem === 'skip') {
          send({ method: 'item/completed', params: {
            threadId: 'thread-1', turnId: 'turn-1', item: {
              id: 'answer', type: 'agentMessage', text: 'Inspection complete.'
            }
          }});
          return send({ method: 'turn/completed', params: {
            threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' }
          }});
        }
        if (workItem === 'escape')
          return send({ id: 'approval-escape', method: 'item/commandExecution/requestApproval', params: {
            threadId: 'thread-1', turnId: 'turn-1', itemId: 'escape', cwd: process.cwd(),
            commandActions: [{ type: 'unknown', command: 'cat /etc/passwd' }]
          }});
        if (workItem === 'environment')
          return send({ id: 'approval-environment', method: 'item/commandExecution/requestApproval', params: {
            threadId: 'thread-1', turnId: 'turn-1', itemId: 'environment', cwd: process.cwd(),
            commandActions: [{ type: 'unknown', command: 'Get-Content env:PATH' }]
          }});
        return send({ id: 'approval-1', method: 'item/commandExecution/requestApproval', params: {
          threadId: 'thread-1', turnId: 'turn-1', itemId: 'list', cwd: process.cwd(),
          commandActions: [{ type: 'unknown', command: 'git ls-files' }]
        }});
      }
      const valid = (workItem === 'inspect' || workItem === 'empty') &&
        text.startsWith('Estimate turn.') &&
        message.params.outputSchema?.properties?.difficulty;
      if (!valid) return send({ id: message.id, error: { code: -4, message: 'invalid estimate' } });
      send({ id: message.id, result: { turn: { id: 'turn-2', status: 'inProgress' } } });
      send({ method: 'item/completed', params: {
        threadId: 'thread-1', turnId: 'turn-2', item: {
          id: 'answer', type: 'agentMessage', text: JSON.stringify(${JSON.stringify(proposal)})
        }
      }});
      return send({ method: 'turn/completed', params: {
        threadId: 'thread-1', turn: { id: 'turn-2', status: 'completed' }
      }});
    }
    if (message.method === 'thread/unsubscribe')
      return send({ id: message.id, result: {} });
  });
`

const input = {
  model: 'local-model',
  port: 41234,
  provider: 'ollama' as const,
  runId: 'run-1',
  workItemDescription: 'Use Codex tools to inspect relevant repository files.',
  workItemId: 'work-item-1'
}

test('runs inspect and estimate turns through Codex and records relevant repository tool calls', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  const child = new OwnedProcess(
    process.execPath,
    ['-e', fakeServer],
    process.env,
    repository,
    true,
    () => {}
  )
  try {
    const result = await runCodexDifficultyEstimate(
      child,
      { ...input, cwd: repository, workItemName: 'Change the proposal generator' },
      new AbortController().signal
    )

    assert.equal(result.estimate.difficulty, 'medium')
    assert.deepEqual(
      result.toolCalls.flatMap(({ commandActions }) => commandActions.map(({ type }) => type)),
      ['unknown', 'unknown']
    )
    assert.equal(
      result.toolCalls[1].commandActions.some(
        (action) => action.type === 'unknown' && action.command === 'cat README.md'
      ),
      true
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('rejects a proposal when the model does not inspect the repository', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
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
      runCodexDifficultyEstimate(
        child,
        { ...input, cwd: repository, workItemName: 'Skip repository tools' },
        new AbortController().signal
      ),
      /did not list repository files/
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('estimates after only listing files when the repository has no tracked files', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  await promisify(execFile)('git', ['init', '--quiet'], { cwd: repository })
  const child = new OwnedProcess(
    process.execPath,
    ['-e', fakeServer],
    process.env,
    repository,
    true,
    () => {}
  )
  try {
    const result = await runCodexDifficultyEstimate(
      child,
      { ...input, cwd: repository, workItemName: 'Empty repository' },
      new AbortController().signal
    )
    assert.equal(result.estimate.difficulty, 'medium')
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('declines POSIX reads outside the repository', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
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
      runCodexDifficultyEstimate(
        child,
        { ...input, cwd: repository, workItemName: 'Escape repository' },
        new AbortController().signal
      ),
      /did not complete/
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('declines PowerShell provider reads outside the repository', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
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
      runCodexDifficultyEstimate(
        child,
        { ...input, cwd: repository, workItemName: 'Read environment' },
        new AbortController().signal
      ),
      /did not complete/
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})
