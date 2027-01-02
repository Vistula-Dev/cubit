import { conversationEntries } from '../../../src/main/attention/conversationEntries.ts'
import { permissionEntries } from '../../../src/main/attention/permissionEntries.ts'
import type { AttentionEntry } from '../../../src/shared/attention.ts'
import { summarizeConversation } from '../../../src/shared/conversations.ts'
import { ImplementationFixture } from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

let fixture: ImplementationFixture

beforeEach(async () => {
  fixture = await ImplementationFixture.create()
})
afterEach(() => fixture.close())
jest.setTimeout(45_000)

async function entries(): Promise<AttentionEntry[]> {
  const state = await fixture.state()
  return [
    ...(await permissionEntries(fixture.service)()),
    ...(await conversationEntries({ cachedState: () => state })())
  ]
}

async function failTurn(conversationId: string, turns: number): Promise<void> {
  await fixture.run({
    action: 'send',
    conversationId,
    prompt: 'fail turn',
    permission: 'allowSafe'
  })
  expect(await fixture.finished(conversationId, turns)).toMatchObject({ status: 'failed' })
}

test('a failed Run is listed once until its retry completes', async () => {
  const conversationId = await fixture.implement()
  expect(await entries()).toEqual([])

  await failTurn(conversationId, 2)
  const [first] = await entries()
  expect(first).toMatchObject({
    kind: 'failedRun',
    note: null,
    source: { workItemId: fixture.workItemId, conversationId }
  })

  // The same Run fails again.
  await failTurn(conversationId, 3)
  const again = await entries()
  expect(again.map(({ id }) => id)).toEqual([first.id])
  expect(again[0].since > first.since).toBe(true)

  await fixture.run({ action: 'retryImplementation', conversationId, permission: 'alwaysAsk' })
  await waitFor(async () => (await entries()).length === 2)
  const [request, retried] = await entries()
  expect(retried).toMatchObject({ id: first.id, note: 'Retry is running' })
  await fixture.run({
    action: 'respondToPermission',
    conversationId,
    activityId: request.source.activityId!,
    decision: 'allowOnce'
  })
  expect((await fixture.finished(conversationId, 4)).status).toBe('completed')
  expect(await entries()).toEqual([])
})

test('a Run interrupted by quitting is listed once after the next start', async () => {
  const conversationId = await fixture.implement()
  await fixture.run({
    action: 'send',
    conversationId,
    prompt: 'ask first',
    permission: 'alwaysAsk'
  })
  await waitFor(async () => (await entries()).length === 1)
  expect(await entries()).toMatchObject([{ kind: 'permission', note: 'Asked by Codex' }])
  // Opening the application again first closes it, which ends the Turn.
  await fixture.reopenWith((state) => state)
  expect(await entries()).toMatchObject([
    { kind: 'failedRun', reason: 'Implementation was interrupted when Cubit quit.' }
  ])
  const saved = (await fixture.state()).conversations.find(({ id }) => id === conversationId)!
  expect(summarizeConversation(saved).failed).toBe(true)
})

test('a Run that the user stopped is not listed', async () => {
  const conversationId = await fixture.implement()
  await fixture.run({
    action: 'send',
    conversationId,
    prompt: 'wait to stop',
    permission: 'allowSafe'
  })
  await fixture.run({ action: 'stop', conversationId })
  await fixture.finished(conversationId, 2)
  expect(await entries()).toEqual([])
  const saved = (await fixture.state()).conversations.find(({ id }) => id === conversationId)!
  expect(summarizeConversation(saved).failed).toBe(false)
})
