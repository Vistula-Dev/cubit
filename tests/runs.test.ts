import { strict as assert } from 'node:assert'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { CodexRun } from '../src/main/providers/CodexRun.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { runEventSchema, runRequestSchema, type RunEvent } from '../src/shared/runs.ts'

test('Run IPC drives Codex, streams validated events, interrupts, and excludes secrets', async () => {
  assert.equal(
    runRequestSchema.safeParse({
      action: 'start',
      runId: crypto.randomUUID(),
      provider: 'ollama',
      model: 'model',
      cwd: 'C:\\project',
      sandbox: 'read-only',
      approvalPolicy: 'never',
      prompt: 'task',
      secret: 'must-not-cross-ipc'
    }).success,
    false
  )
  assert.equal(
    runEventSchema.safeParse({
      runId: crypto.randomUUID(),
      type: 'failed',
      message: 'Run failed.',
      rawError: 'must-not-cross-ipc'
    }).success,
    false
  )

  const script = String.raw`
    const rl = require('node:readline').createInterface({input: process.stdin});
    let turn = 0;
    let declined = false;
    rl.on('line', line => {
      const message = JSON.parse(line);
      if (message.method === 'thread/start') {
        const valid = message.params.modelProvider === 'ollama' &&
          message.params.model === 'model' && message.params.cwd === process.cwd() &&
          message.params.sandbox === 'read-only' && message.params.approvalPolicy === 'never';
        return process.stdout.write(JSON.stringify(valid
          ? {id: message.id, result: {thread: {id: 'thread'}}}
          : {id: message.id, error: {code: -1, message: 'secret'}}) + '\n');
      }
      if (message.method === 'turn/start') {
        turn += 1;
        process.stdout.write(JSON.stringify({id: message.id, result: {turn: {id: 'turn-' + turn, status: 'inProgress'}}}) + '\n');
        if (turn === 1) setTimeout(() => {
          process.stdout.write(JSON.stringify({method: 'item/agentMessage/delta', params: {threadId: 'thread', turnId: 'turn-1', itemId: 'item', delta: 'OK'}}) + '\n');
          process.stdout.write(JSON.stringify({method: 'turn/completed', params: {threadId: 'thread', turn: {id: 'turn-1', status: 'completed', error: null}}}) + '\n');
        }, 5);
        if (turn === 2) setTimeout(() => process.stdout.write(JSON.stringify({id: 'approval', method: 'item/commandExecution/requestApproval', params: {threadId: 'thread', turnId: 'turn-2', itemId: 'item'}}) + '\n'), 5);
        if (turn === 3) setTimeout(() => process.stdout.write(JSON.stringify({method: 'item/agentMessage/delta', params: {threadId: 'thread', turnId: 'turn-3', itemId: 'item', delta: 42}}) + '\n'), 5);
        return;
      }
      if (message.id === 'approval') {
        declined = message.result?.decision === 'decline';
        return;
      }
      if (message.method === 'turn/interrupt') {
        process.stdout.write(JSON.stringify({id: message.id, result: {}}) + '\n');
        if (!declined) process.stdout.write('{"approval":"not declined"}\n');
        setTimeout(() => process.stdout.write(JSON.stringify({method: 'turn/completed', params: {threadId: 'thread', turn: {id: 'turn-2', status: 'interrupted', error: null}}}) + '\n'), 5);
      }
    });
  `
  let processStopped = (): void => {}
  const child = new OwnedProcess(
    process.execPath,
    ['-e', script],
    process.env,
    tmpdir(),
    true,
    () => processStopped()
  )
  const selection = {
    runId: crypto.randomUUID(),
    provider: 'ollama' as const,
    model: 'model',
    cwd: tmpdir(),
    sandbox: 'read-only' as const,
    approvalPolicy: 'never' as const,
    prompt: 'task'
  }
  try {
    const events: RunEvent[] = []
    const first = new CodexRun(child, selection, (event) =>
      events.push(runEventSchema.parse(event))
    )
    await first.start()
    await delay(30)
    assert.deepEqual(
      events.map(({ type }) => type),
      ['started', 'delta', 'completed']
    )
    assert.equal(events.find(({ type }) => type === 'delta')?.message, 'OK')

    const secondEvents: RunEvent[] = []
    const second = new CodexRun(child, { ...selection, runId: crypto.randomUUID() }, (event) =>
      secondEvents.push(runEventSchema.parse(event))
    )
    await second.start()
    await delay(20)
    assert.equal(child.running, true, 'approval denial must not stop app-server')
    await second.cancel()
    assert.equal(child.running, true, 'successful interrupt must keep app-server running')
    await delay(30)
    assert.deepEqual(
      secondEvents.map(({ type }) => type),
      ['started', 'interrupted']
    )

    const thirdEvents: RunEvent[] = []
    const third = new CodexRun(child, { ...selection, runId: crypto.randomUUID() }, (event) =>
      thirdEvents.push(event)
    )
    processStopped = () => third.processStopped()
    await third.start()
    for (let retry = 0; retry < 20 && child.running; retry++) await delay(20)
    assert.deepEqual(
      thirdEvents.map(({ type }) => type),
      ['started', 'failed']
    )
    assert.equal(child.running, false)
  } finally {
    await child.stop()
  }
})
