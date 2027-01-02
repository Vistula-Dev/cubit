import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { conversationEntries } from '../../../src/main/attention/conversationEntries.ts'
import { permissionEntries } from '../../../src/main/attention/permissionEntries.ts'
import type { AttentionEntry } from '../../../src/shared/attention.ts'
import type { Conversation, ConversationPermission } from '../../../src/shared/conversations.ts'
import { createFakeRuntime } from '../../support/fakeRuntime.ts'
import { ImplementationFixture } from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

/** A Work Item whose implementation completed its first Turn. */
class RunFixture {
  readonly fixture: ImplementationFixture
  readonly conversationId: string

  private constructor(fixture: ImplementationFixture, conversationId: string) {
    this.fixture = fixture
    this.conversationId = conversationId
  }

  static async open(t: TestContext): Promise<RunFixture> {
    const fixture = await ImplementationFixture.create()
    t.after(() => fixture.close())
    return new RunFixture(fixture, await fixture.implement())
  }

  async entries(): Promise<AttentionEntry[]> {
    const state = await this.fixture.state()
    return [
      ...(await permissionEntries(this.fixture.service)()),
      ...(await conversationEntries({ cachedState: () => state })())
    ]
  }

  async send(prompt: string, permission: ConversationPermission = 'allowSafe'): Promise<void> {
    const { fixture, conversationId } = this
    await fixture.run({ action: 'send', conversationId, prompt, permission })
  }

  finished(turns: number): Promise<Conversation> {
    return this.fixture.finished(this.conversationId, turns)
  }
}

test('a failed Run is listed once until its retry completes', async (t) => {
  const run = await RunFixture.open(t)
  const { fixture, conversationId } = run
  assert.deepEqual(await run.entries(), [])

  await run.send('fail turn')
  await run.finished(2)
  const [first, ...others] = await run.entries()
  assert.equal(others.length, 0)
  assert.equal(first.kind, 'failedRun')
  assert.equal(first.note, null)
  assert.deepEqual(first.source, { workItemId: fixture.workItemId, conversationId })

  // The same Run fails again.
  await run.send('fail turn')
  await run.finished(3)
  const again = await run.entries()
  assert.deepEqual(
    again.map(({ id }) => id),
    [first.id]
  )
  assert.ok(again[0].since > first.since)

  await fixture.run({ action: 'retryImplementation', conversationId, permission: 'alwaysAsk' })
  await waitFor(async () => (await run.entries()).length === 2)
  const [request, retried] = await run.entries()
  assert.equal(retried.id, first.id)
  assert.equal(retried.note, 'Retry is running')
  await fixture.run({
    action: 'respondToPermission',
    conversationId,
    activityId: request.source.activityId!,
    decision: 'allowOnce'
  })
  assert.equal((await run.finished(4)).status, 'completed')
  assert.deepEqual(await run.entries(), [])
})

test('quitting during a permission request leaves only the interrupted Run', async (t) => {
  const run = await RunFixture.open(t)
  await run.send('ask first', 'alwaysAsk')
  await waitFor(async () => (await run.entries()).length === 1)
  const [request] = await run.entries()
  assert.equal(request.kind, 'permission')
  assert.equal(request.note, 'Asked by Codex')
  // Opening the application again first closes it, which ends the Turn.
  await run.fixture.reopenWith((state) => state)
  assert.deepEqual(
    (await run.entries()).map(({ kind, reason }) => ({ kind, reason })),
    [{ kind: 'failedRun', reason: 'Implementation was interrupted when Cubit quit.' }]
  )
})

test('a Run that the user stopped is not listed', async (t) => {
  const run = await RunFixture.open(t)
  await run.send('wait to stop')
  await run.fixture.run({ action: 'stop', conversationId: run.conversationId })
  await run.finished(2)
  assert.deepEqual(await run.entries(), [])
})

test('a Run that the user stopped while its agent was starting is not listed', async (t) => {
  const run = await RunFixture.open(t)
  const { fixture, conversationId } = run
  const runtime = createFakeRuntime({
    openThread: (_request, signal) =>
      new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true })
      })
  })
  runtime.process.listSkills = async (cwd) => [
    {
      name: 'method',
      description: 'method',
      path: join(cwd, 'method', 'SKILL.md'),
      scope: 'repo',
      enabled: true
    }
  ]
  fixture.connect = async () => ({ process: runtime.process, model: 'test-model' })
  const refused = fixture.refusal({
    action: 'send',
    conversationId,
    prompt: 'never starts',
    permission: 'allowSafe'
  })
  await waitFor(() => runtime.openCalls.length)
  await fixture.run({ action: 'stop', conversationId })
  await refused
  await run.finished(2)
  assert.equal((await fixture.workItem()).implementationRuns[0].status, 'paused')
  assert.deepEqual(await run.entries(), [])
})
