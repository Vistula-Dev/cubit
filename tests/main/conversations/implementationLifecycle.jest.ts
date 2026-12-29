import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAcceptedPlans } from '../../../src/shared/workItems/planning.ts'
import { ImplementationFixture, otherTarget, target } from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

let fixture: ImplementationFixture

beforeEach(async () => {
  fixture = await ImplementationFixture.create()
})
afterEach(() => fixture.close())
jest.setTimeout(45_000)

test('accepting the implementation commits all work and reviews it with check results', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()
  await writeFile(join(workspace, 'user-edit.txt'), 'Human change')
  const reviewId = await fixture.review(id)
  expect(fixture.latest(reviewId)).toMatchObject({
    purpose: 'review',
    reviewRun: { profile: { target } }
  })
  expect(fixture.latest(reviewId).turns[0].assistantText).toContain('## Fulfillment')
  const stages = ['review_requested', 'checks_started', 'checks_complete', 'review_started']
  const { timeline } = await fixture.workItem()
  expect(timeline.map(({ type }) => type).filter((type) => stages.includes(type))).toEqual(stages)
  expect(await fixture.git(['log', '-1', '--format=%s'], workspace)).toBe(
    'feat: Make the interface yellow'
  )
  expect(await fixture.git(['show', 'HEAD:user-edit.txt'], workspace)).toBe('Human change')
  expect(await fixture.refusal({ action: 'finishImplementation', conversationId: id })).toContain(
    'no changes'
  )
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('2')
})

test('a revised plan continues the same implementation and Review', async () => {
  const id = await fixture.implement()
  const reviewId = await fixture.review(id)
  const revised = await fixture.run({
    action: 'acceptPlan',
    conversationId: fixture.planningId,
    proposalId: await fixture.proposePlan('\n\nRevised plan.')
  })
  expect(revised).toMatchObject({
    implementationTargetRequired: false,
    conversation: { id, implementationRun: { profile: { target } } }
  })
  await fixture.finished(id, 2)
  expect(await readFile(join(await fixture.workspace(), 'implementation.txt'), 'utf8')).toBe(
    'revised yellow'
  )
  expect(
    await fixture.run({
      action: 'finishImplementation',
      conversationId: id,
      target: otherTarget
    })
  ).toMatchObject({ conversation: { id: reviewId, target } })
  await fixture.finished(reviewId, 2)
  const item = await fixture.workItem()
  const count = (type: string): number =>
    item.timeline.filter((entry) => entry.type === type).length
  expect(getAcceptedPlans(item)).toHaveLength(2)
  expect(count('implementation_accepted')).toBe(2)
  expect(count('implementation_started')).toBe(1)
  expect(await fixture.lifecycle()).toBe('review')
})

test('an implementation Turn interrupted by closing the application can be resumed', async () => {
  const id = await fixture.implement()
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'fail turn',
    permission: 'allowSafe'
  })
  expect(await fixture.finished(id, 2)).toMatchObject({ status: 'failed' })
  await fixture.reopenWith((state) => ({
    ...state,
    conversations: state.conversations.map((candidate) =>
      candidate.id === id
        ? {
            ...candidate,
            status: 'active',
            turns: candidate.turns.map((turn, index) =>
              index === 1 ? { ...turn, status: 'active', error: null } : turn
            )
          }
        : candidate
    ),
    workItems: state.workItems.map((item) => ({
      ...item,
      implementationRuns: item.implementationRuns.map((run) => ({
        ...run,
        status: 'active',
        finishedAt: null
      }))
    }))
  }))
  const { conversation } = await fixture.run({ action: 'read', conversationId: id })
  expect(conversation!.status).toBe('interrupted')
  expect(conversation!.turns.at(-1)!.assistantText).toBe('Implemented changes.')
  await fixture.run({ action: 'retryImplementation', conversationId: id })
  const resumed = await fixture.finished(id, 3)
  expect(resumed.status).toBe('completed')
  expect(resumed.turns.at(-1)!.promptOrigin).toBe('injected')
})

test('a message to an accepted implementation reopens it', async () => {
  const id = await fixture.implement()
  await fixture.review(id)
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'follow-up user feedback',
    permission: 'allowSafe'
  })
  expect((await fixture.finished(id, 2)).turns.at(-1)!.promptOrigin).toBe('user')
  expect(await fixture.lifecycle()).toBe('implementing')
})

test('retrying an implementation uses the selected permission level and keeps pending requests open if raised', async () => {
  const id = await fixture.implement()
  expect(fixture.latest(id).turns[0].permission).toBe('allowAll')

  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'fail turn',
    permission: 'allowSafe'
  })
  expect(await fixture.finished(id, 2)).toMatchObject({
    status: 'failed',
    permission: 'allowSafe'
  })

  expect(
    await fixture.refusal({
      action: 'selectPermission',
      conversationId: fixture.planningId,
      permission: 'allowAll'
    })
  ).toContain('read-only')
  expect(
    await fixture.refusal({
      action: 'selectPermission',
      conversationId: id,
      permission: 'restricted'
    })
  ).toContain('requires write permission')
  expect(
    await fixture.refusal({
      action: 'retryImplementation',
      conversationId: id,
      permission: 'restricted'
    })
  ).toContain('requires write permission')

  const selected = await fixture.run({
    action: 'selectPermission',
    conversationId: id,
    permission: 'alwaysAsk'
  })
  expect(selected.conversation.permission).toBe('alwaysAsk')
  const planning = await fixture.run({ action: 'read', conversationId: fixture.planningId })
  expect(planning.conversation?.permission).toBeUndefined()

  await fixture.run({
    action: 'retryImplementation',
    conversationId: id,
    permission: 'alwaysAsk'
  })
  const pending = await waitFor(() => {
    const turn = fixture.latest(id).turns[2]
    const request = turn?.activities.find(
      (activity) => activity.type === 'permission' && activity.status === 'pending'
    )
    return request ? { turn, request } : null
  })
  expect(pending.turn.permission).toBe('alwaysAsk')

  const raised = await fixture.run({
    action: 'selectPermission',
    conversationId: id,
    permission: 'allowAll'
  })
  expect(raised.conversation.permission).toBe('allowAll')
  expect(raised.conversation.turns[2].permission).toBe('alwaysAsk')
  expect(
    raised.conversation.turns[2].activities.find(
      ({ id: activityId }) => activityId === pending.request.id
    )?.status
  ).toBe('pending')
  expect(fixture.service.pendingPermissions().map(({ activityId }) => activityId)).toContain(
    pending.request.id
  )

  await fixture.run({
    action: 'respondToPermission',
    conversationId: id,
    activityId: pending.request.id,
    decision: 'allowOnce'
  })
  const resumed = await fixture.finished(id, 3)
  expect(resumed.status).toBe('completed')
  expect(resumed.turns[2].permission).toBe('alwaysAsk')
  expect(await readFile(join(await fixture.workspace(), 'implementation.txt'), 'utf8')).toBe(
    'recovered yellow'
  )

  await fixture.run({ action: 'send', conversationId: id, prompt: 'continue with raised level' })
  const next = await fixture.finished(id, 4)
  expect(next.turns[3].permission).toBe('allowAll')
})
