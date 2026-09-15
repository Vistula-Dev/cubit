import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { CodexRun } from '../src/main/providers/CodexRun.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { codexRunMessageSchema } from '../src/main/providers/protocol.ts'
import {
  runEventSchema,
  runReplySchema,
  runRequestSchema,
  type RunEvent,
  type RunStartRequest
} from '../src/shared/runs.ts'

const secret = 'secret-api-key-from-provider'
const fakeServer = String.raw`
  const rl = require('node:readline').createInterface({ input: process.stdin });
  let mode;
  let threadId = 'thread';
  let turnId = 'turn';
  const approvals = new Set();
  const send = value => process.stdout.write(JSON.stringify(value) + '\n');
  process.stderr.write('${secret}');
  rl.on('line', line => {
    const message = JSON.parse(line);
    if (message.method === 'thread/start') {
      mode = message.params.model;
      const valid = message.params.modelProvider === (mode === 'lmstudio' ? 'lmstudio' : 'ollama-launch') &&
        message.params.cwd === process.cwd() &&
        message.params.sandbox === 'read-only' &&
        message.params.approvalPolicy === 'never' &&
        message.params.serviceName === 'ai_agile' &&
        JSON.stringify(message.params.config) === JSON.stringify(
          mode === 'nonthinking' ? { model_reasoning_effort: 'none' } : undefined
        );
      if (mode === 'rpc-error') return send({ id: message.id, error: { code: -7, message: '${secret}' } });
      return send(valid
        ? { id: message.id, result: { thread: { id: threadId } } }
        : { id: message.id, error: { code: -1, message: '${secret}' } });
    }
    if (message.method === 'turn/start') {
      const valid = message.params.threadId === threadId &&
        JSON.stringify(message.params.input) === JSON.stringify([{
          type: 'text',
          text: 'The current working directory is the project repository. Inspect relevant files there before responding.\n\nTask:\ntask'
        }]);
      if (!valid) return send({ id: message.id, error: { code: -2, message: '${secret}' } });
      send({ id: message.id, result: { turn: { id: turnId, status: 'inProgress' } } });
      setTimeout(() => {
        if (mode === 'complete' || mode === 'nonthinking' || mode === 'lmstudio') {
          send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'item', delta: 'Hello ' } });
          send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'item', delta: 'world' } });
          send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'item', text: 'Hello world', phase: null } } });
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', error: '${secret}' } } });
        } else if (mode === 'intermediate') {
          send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'commentary', text: 'hello', phase: 'commentary' } } });
          send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'final', text: 'Repository summary.', phase: 'final_answer' } } });
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', error: null } } });
        } else if (mode === 'delta-only') {
          send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'commentary', delta: 'Inspecting files.' } });
          send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'commentary', phase: 'commentary' } } });
          send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'final', delta: 'Repository summary.' } });
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', error: null } } });
        } else if (mode === 'no-final') {
          send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'commandExecution', id: 'command' } } });
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', error: null } } });
        } else if (mode === 'final-message') {
          send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'commandExecution', id: 'command' } } });
          send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'item', text: 'Final output' } } });
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', error: null } } });
        } else if (mode === 'approvals') {
          for (const [id, method] of [
            ['command', 'item/commandExecution/requestApproval'],
            ['file', 'item/fileChange/requestApproval'],
            ['permission', 'item/permissions/requestApproval']
          ]) send({ id, method, params: { threadId, turnId, itemId: 'item' } });
        } else if (mode === 'structured-error') {
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'failed', error: { code: 'tool_unsupported', message: 'The selected model does not support tools.' } } } });
        } else if (mode === 'malformed') {
          send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'item', delta: 42 } });
        }
      }, 5);
      return;
    }
    if (['command', 'file', 'permission'].includes(message.id)) {
      if (message.result?.decision === 'decline') approvals.add(message.id);
      if (approvals.size === 3)
        send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'failed', error: 'Agent was denied permission.' } } });
      return;
    }
    if (message.method === 'turn/interrupt') {
      send({ id: message.id, result: {} });
      if (mode === 'interrupt')
        setTimeout(() => send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'interrupted', error: null } } }), 5);
    }
  });
`

interface RunFixture {
  child: OwnedProcess
  events: RunEvent[]
  run: CodexRun
}

function createRun(
  model: string,
  thinking: boolean | null = null,
  provider: 'ollama' | 'lmstudio' = 'ollama',
  outputFormat?: RunStartRequest['outputFormat']
): RunFixture {
  let processStopped = (): void => {}
  const events: RunEvent[] = []
  const child = new OwnedProcess(
    process.execPath,
    ['-e', fakeServer],
    process.env,
    tmpdir(),
    true,
    () => processStopped()
  )
  const selection: RunStartRequest = {
    action: 'start',
    runId: crypto.randomUUID(),
    provider,
    model,
    cwd: tmpdir(),
    sandbox: 'read-only',
    approvalPolicy: 'never',
    prompt: 'task',
    ...(outputFormat ? { outputFormat } : {})
  }
  const run = new CodexRun(
    child,
    selection,
    (event) => events.push(runEventSchema.parse(event)),
    () => {},
    thinking
  )
  processStopped = () => run.processStopped()
  return { child, events, run }
}

async function waitFor(check: () => boolean, timeout = 7_000): Promise<void> {
  const expires = Date.now() + timeout
  while (!check() && Date.now() < expires) await delay(10)
  expect(check()).toBe(true)
}

describe('public Run contract and lifecycle', () => {
  test('rejects arbitrary controls, secret fields, invalid providers, and unsafe protocol data', () => {
    const runId = crypto.randomUUID()
    expect(runRequestSchema.safeParse({ action: 'exec', command: 'whoami' }).success).toBe(false)
    expect(
      runRequestSchema.safeParse({
        action: 'start',
        runId,
        provider: 'openai',
        model: 'model',
        cwd: tmpdir(),
        sandbox: 'read-only',
        approvalPolicy: 'never',
        prompt: 'task',
        env: { OPENAI_API_KEY: secret },
        args: ['danger'],
        url: 'https://example.test'
      }).success
    ).toBe(false)
    expect(
      codexRunMessageSchema.safeParse({
        method: 'item/agentMessage/delta',
        params: { threadId: 'thread', turnId: 'turn', itemId: 'item', delta: 42 }
      }).success
    ).toBe(false)
    expect(
      codexRunMessageSchema.safeParse({
        method: 'item/completed',
        params: {
          threadId: 'thread',
          turnId: 'turn',
          item: { type: 'agentMessage', id: 'item', text: 'final', phase: null }
        }
      }).success
    ).toBe(true)
    expect(
      runEventSchema.safeParse({ runId, type: 'failed', message: 'Run failed.', rawError: secret })
        .success
    ).toBe(false)
    expect(
      runReplySchema.safeParse({ accepted: false, error: 'safe', exception: secret }).success
    ).toBe(false)
  })

  test('sends the selected Run exactly and exposes only a completed final message', async () => {
    const fixture = createRun('complete')
    try {
      await fixture.run.start()
      await waitFor(() => fixture.events.at(-1)?.type === 'completed')
      expect(fixture.events).toEqual([
        { runId: fixture.run.id, type: 'started', message: 'Run started.' },
        {
          runId: fixture.run.id,
          type: 'completed',
          message: 'Run completed.',
          output: 'Hello world'
        }
      ])
      expect(JSON.stringify(fixture.events)).not.toContain(secret)
    } finally {
      await fixture.child.stop()
    }
  })

  test('disables reasoning for models that do not support thinking', async () => {
    const fixture = createRun('nonthinking', false)
    try {
      await fixture.run.start()
      await waitFor(() => fixture.events.at(-1)?.type === 'completed')
    } finally {
      await fixture.child.stop()
    }
  })

  test('ignores commentary and fails a completed turn without a final message', async () => {
    const fixture = createRun('intermediate')
    try {
      await fixture.run.start()
      await waitFor(() => fixture.events.at(-1)?.type === 'completed')
      expect(fixture.events).toEqual([
        { runId: fixture.run.id, type: 'started', message: 'Run started.' },
        {
          runId: fixture.run.id,
          type: 'completed',
          message: 'Run completed.',
          output: 'Repository summary.'
        }
      ])
    } finally {
      await fixture.child.stop()
    }
    const incomplete = createRun('no-final')
    try {
      await incomplete.run.start()
      await waitFor(() => incomplete.events.at(-1)?.type === 'failed')
      expect(incomplete.events.at(-1)).toEqual({
        runId: incomplete.run.id,
        type: 'failed',
        message: 'The model did not produce a final response.'
      })
    } finally {
      await incomplete.child.stop()
    }
  })

  test('uses only the latest non-commentary delta when a completed turn has no final item', async () => {
    const fixture = createRun('delta-only')
    try {
      await fixture.run.start()
      await waitFor(() => fixture.events.at(-1)?.type === 'completed')
      expect(fixture.events.at(-1)).toEqual({
        runId: fixture.run.id,
        type: 'completed',
        message: 'Run completed.',
        output: 'Repository summary.'
      })
    } finally {
      await fixture.child.stop()
    }
  })

  test('uses the built-in LM Studio provider without the Ollama profile alias', async () => {
    const fixture = createRun('lmstudio', null, 'lmstudio')
    try {
      await fixture.run.start()
      await waitFor(() => fixture.events.at(-1)?.type === 'completed')
    } finally {
      await fixture.child.stop()
    }
  })

  test('declines every supported approval and exposes its terminal diagnostic', async () => {
    const fixture = createRun('approvals')
    try {
      await fixture.run.start()
      await waitFor(() => fixture.events.at(-1)?.type === 'failed')
      expect(fixture.events).toEqual([
        { runId: fixture.run.id, type: 'started', message: 'Run started.' },
        { runId: fixture.run.id, type: 'failed', message: 'Agent was denied permission.' }
      ])
      expect(JSON.stringify(fixture.events)).not.toContain(secret)
    } finally {
      await fixture.child.stop()
    }
  })

  test('exposes a structured terminal failure without completing the Run', async () => {
    const fixture = createRun('structured-error')
    try {
      await fixture.run.start()
      await waitFor(() => fixture.events.at(-1)?.type === 'failed')
      expect(fixture.events.at(-1)).toEqual({
        runId: fixture.run.id,
        type: 'failed',
        message: 'The selected model does not support tools.'
      })
    } finally {
      await fixture.child.stop()
    }
  })

  test('interrupts cooperatively and kills a process that never reports a terminal state', async () => {
    const cooperative = createRun('interrupt')
    try {
      await cooperative.run.start()
      await cooperative.run.cancel()
      expect(cooperative.events.at(-1)?.type).toBe('interrupted')
      expect(cooperative.child.running).toBe(true)
    } finally {
      await cooperative.child.stop()
    }

    const stuck = createRun('stuck')
    try {
      await stuck.run.start()
      const startedAt = Date.now()
      await stuck.run.cancel()
      expect(Date.now() - startedAt).toBeLessThan(7_000)
      expect(stuck.events.at(-1)?.type).toBe('interrupted')
      expect(stuck.child.running).toBe(false)
    } finally {
      await stuck.child.stop()
    }
  })

  test('stops malformed providers and never exposes stderr or JSON-RPC error text', async () => {
    const malformed = createRun('malformed')
    try {
      await malformed.run.start()
      await waitFor(() => !malformed.child.running)
      expect(malformed.events.map(({ type }) => type)).toEqual(['started', 'failed'])
      expect(JSON.stringify(malformed.events)).not.toContain(secret)
    } finally {
      await malformed.child.stop()
    }

    const rpcError = createRun('rpc-error')
    try {
      const error = await rpcError.run.start().catch((cause: unknown) => cause)
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('RPC -7')
      expect((error as Error).message).not.toContain(secret)
    } finally {
      await rpcError.child.stop()
    }
  })
})
