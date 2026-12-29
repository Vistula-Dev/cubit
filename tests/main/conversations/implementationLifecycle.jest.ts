import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAcceptedPlans } from '../../../src/shared/workItems/planning.ts'
import { getSavedVersions } from '../../../src/shared/workItems/savedVersions.ts'
import { ImplementationFixture, otherTarget, target } from '../../support/implementationFixture.ts'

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
  expect(fixture.activities).toEqual(['implementing', 'committing', 'checking', 'reviewing'])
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
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('3')
})

test('saved versions with a clean worktree can be accepted and reviewed together', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'write file second.txt: version two',
    permission: 'allowSafe'
  })
  await fixture.finished(id, 2)

  expect(await fixture.git(['status', '--porcelain'], workspace)).toBe('')
  expect(getSavedVersions((await fixture.workItem()).timeline)).toHaveLength(2)
  expect(await fixture.lifecycle()).toBe('implementing')
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toEqual({
    ok: true,
    hasChanges: true,
    hasDiff: true,
    hasUnsavedChanges: false
  })
  const changes = await fixture.run({ action: 'implementationChanges', conversationId: id })
  expect(changes.hasChanges).toBe(true)
  expect(changes.diff).toContain('implementation.txt')
  expect(changes.diff).toContain('second.txt')

  const headBeforeAccept = await fixture.git(['rev-parse', 'HEAD'], workspace)
  const commitCountBeforeAccept = await fixture.git(['rev-list', '--count', 'HEAD'], workspace)
  const reviewId = await fixture.review(id)

  // Accepting an already-saved clean worktree creates no extra commit and records HEAD.
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe(
    commitCountBeforeAccept
  )
  const item = await fixture.workItem()
  const accepted = item.timeline.findLast((entry) => entry.type === 'implementation_accepted')
  expect(accepted?.payload?.commit).toBe(headBeforeAccept)
  expect(item.implementationRuns.at(-1)?.stageResult?.changedFiles).toEqual(
    expect.arrayContaining(['implementation.txt', 'second.txt'])
  )
  expect(fixture.latest(reviewId).turns[0].assistantText).toContain('## Fulfillment')
  expect(await fixture.refusal({ action: 'finishImplementation', conversationId: id })).toContain(
    'no changes'
  )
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
