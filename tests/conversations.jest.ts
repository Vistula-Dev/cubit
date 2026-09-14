import { setTimeout as delay } from 'node:timers/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConversationService } from '../src/main/conversations/ConversationService.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { conversationRequestSchema, type ConversationEvent } from '../src/shared/conversations.ts'

const fakeServer = String.raw`
  const rl = require('node:readline').createInterface({ input: process.stdin });
  const send = value => process.stdout.write(JSON.stringify(value) + '\n');
  let turn = 0;
  let started = false;
  rl.on('line', line => {
    const message = JSON.parse(line);
    const policyIsSafe = message.params?.cwd === process.cwd() &&
      message.params?.sandbox === 'read-only' &&
      message.params?.approvalPolicy === 'never' &&
      message.params?.serviceName === 'ai_agile';
    if (message.method === 'thread/start') {
      const valid = policyIsSafe && !started;
      started = true;
      return send(valid
        ? { id: message.id, result: { thread: { id: 'provider-thread' } } }
        : { id: message.id, error: { code: -1, message: 'unsafe or restarted' } });
    }
    if (message.method === 'thread/resume') return send(policyIsSafe && started && message.params.threadId === 'provider-thread'
      ? { id: message.id, result: { thread: { id: 'provider-thread' } } }
      : { id: message.id, error: { code: -2, message: 'wrong thread' } });
    if (message.method === 'turn/start') {
      turn += 1;
      const id = 'provider-turn-' + turn;
      const prompt = message.params.input[0].text;
      if (prompt === 'immediate') {
        return process.stdout.write([
          { id: message.id, result: { turn: { id, status: 'inProgress' } } },
          { method: 'item/agentMessage/delta', params: { threadId: 'provider-thread', turnId: id, itemId: 'item', delta: 'Hello ' } },
          { method: 'item/agentMessage/delta', params: { threadId: 'provider-thread', turnId: id, itemId: 'item', delta: 'world' } },
          { method: 'turn/completed', params: { threadId: 'provider-thread', turn: { id, status: 'completed' } } }
        ].map(JSON.stringify).join('\n') + '\n');
      }
      send({ id: message.id, result: { turn: { id, status: 'inProgress' } } });
      setTimeout(() => {
        if (prompt === 'malformed')
          return send({ method: 'item/agentMessage/delta', params: { threadId: 'provider-thread', turnId: id, itemId: 'item', delta: 42 } });
        send({ method: 'item/agentMessage/delta', params: { threadId: 'provider-thread', turnId: id, itemId: 'item', delta: prompt === 'stop' ? 'Partial' : 'Hello ' } });
        if (prompt !== 'stop') {
          send({ method: 'item/agentMessage/delta', params: { threadId: 'provider-thread', turnId: id, itemId: 'item', delta: 'world' } });
          send({ method: 'turn/completed', params: { threadId: 'provider-thread', turn: { id, status: 'completed' } } });
        }
      }, 5);
      return;
    }
    if (message.method === 'turn/interrupt') {
      send({ id: message.id, result: {} });
      setTimeout(() => send({ method: 'turn/completed', params: { threadId: 'provider-thread', turn: { id: message.params.turnId, status: 'interrupted' } } }), 5);
    }
  });
`

async function waitFor(check: () => boolean, timeout = 7_000): Promise<void> {
  const expires = Date.now() + timeout
  while (!check() && Date.now() < expires) await delay(10)
  expect(check()).toBe(true)
}

describe('public Conversation contract', () => {
  test('starts, resumes, streams, rejects overlap, and interrupts with partial output', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'ai-agile-conversation-'))
    const projectId = crypto.randomUUID()
    const events: ConversationEvent[] = []
    let processStopped = (): void => {}
    const child = new OwnedProcess(
      process.execPath,
      ['-e', fakeServer],
      process.env,
      repository,
      true,
      () => processStopped()
    )
    const service = new ConversationService(
      async (requestedProjectId) => {
        expect(requestedProjectId).toBe(projectId)
        return repository
      },
      async () => ({ process: child, model: 'configured-model', effort: 'high' }),
      (event) => events.push(event)
    )
    processStopped = () => service.processStopped()

    try {
      const first = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(first.ok).toBe(true)
      if (!first.ok || !first.conversation) return
      const conversationId = first.conversation.id
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'completed')
      expect(events.at(-1)?.conversation.turns[0].assistantText).toBe('Hello world')

      const second = service.request({ action: 'send', conversationId, prompt: 'stop' })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')
      const overlapping = await service.request({ action: 'send', conversationId, prompt: 'third' })
      expect(overlapping).toEqual({ ok: false, error: 'A Conversation Turn is already active.' })
      expect(await service.request({ action: 'send', projectId, prompt: 'third' })).toEqual({
        ok: false,
        error: 'A Conversation Turn is already active.'
      })
      await service.request({ action: 'stop', conversationId })
      await second
      expect(events.at(-1)?.conversation.turns.at(-1)).toMatchObject({
        prompt: 'stop',
        assistantText: 'Partial',
        status: 'interrupted'
      })
      expect((await service.request({ action: 'read', projectId })).ok).toBe(true)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('rejects renderer authority and malformed provider messages', async () => {
    const projectId = crypto.randomUUID()
    expect(
      conversationRequestSchema.safeParse({ action: 'send', projectId, prompt: 'x', cwd: tmpdir() })
        .success
    ).toBe(false)
    expect(
      conversationRequestSchema.safeParse({
        action: 'send',
        projectId,
        prompt: 'x',
        sandbox: 'workspace-write'
      }).success
    ).toBe(false)
    expect(conversationRequestSchema.safeParse({ action: 'exec', command: 'whoami' }).success).toBe(
      false
    )

    const repository = await mkdtemp(join(tmpdir(), 'ai-agile-malformed-'))
    const events: ConversationEvent[] = []
    let processStopped = (): void => {}
    const child = new OwnedProcess(
      process.execPath,
      ['-e', fakeServer],
      process.env,
      repository,
      true,
      () => processStopped()
    )
    const service = new ConversationService(
      async () => repository,
      async () => ({ process: child }),
      (event) => events.push(event)
    )
    processStopped = () => service.processStopped()
    try {
      await service.request({ action: 'send', projectId, prompt: 'malformed' })
      await waitFor(() => !child.running)
      expect(events.at(-1)?.conversation.turns.at(-1)?.status).toBe('failed')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })
})
