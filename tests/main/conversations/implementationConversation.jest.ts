import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAcceptedPlans } from '../../../src/shared/workItems/planning.ts'
import { ImplementationFixture, otherTarget, target } from '../../support/implementationFixture.ts'

let fixture: ImplementationFixture

beforeEach(async () => {
  fixture = await ImplementationFixture.create()
})
afterEach(() => fixture.close())
jest.setTimeout(45_000)

test('a plan is accepted only with a model, a free Run slot and a usable method', async () => {
  const accept = {
    action: 'acceptPlan',
    conversationId: fixture.planningId,
    proposalId: fixture.proposalId
  } as const
  expect(await fixture.run(accept)).toMatchObject({ implementationTargetRequired: true })
  expect((await fixture.workItem()).workspace).toBeNull()

  fixture.slot = 'another-run'
  expect(await fixture.refusal({ ...accept, target })).toContain('already active')
  fixture.slot = null

  const workspace = await fixture.projects.workspaces.prepare(fixture.workItemId)
  await writeFile(join(workspace, 'method/cubit-skill.json'), JSON.stringify({ slots: ['review'] }))
  expect(await fixture.refusal({ ...accept, target })).toContain('implementation')
  expect(getAcceptedPlans(await fixture.workItem())).toHaveLength(0)
  expect(fixture.slot).toBeNull()
})

test('an accepted plan starts a separate implementation without committing', async () => {
  const id = await fixture.implement()
  expect(id).not.toBe(fixture.planningId)
  expect(fixture.latest(id).turns[0].promptOrigin).toBe('injected')
  const workspace = await fixture.workspace()
  expect(await fixture.git(['branch', '--show-current'], workspace)).toBe('cubit/yellow-interface')
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('1')
  expect(await fixture.git(['status', '--short'])).toBe('')
  expect(
    await fixture.refusal({
      action: 'send',
      conversationId: id,
      prompt: 'feedback',
      permission: 'restricted'
    })
  ).toContain('requires write permission')
  expect(await fixture.refusal({ action: 'finishImplementation', conversationId: id })).toContain(
    'Model Target'
  )
  expect(await fixture.refusal({ action: 'retryImplementation', conversationId: id })).toContain(
    'cannot be retried'
  )
})

test('a Run keeps the method it started with until the method is restarted', async () => {
  const id = await fixture.implement()
  const prior = structuredClone(fixture.latest(id).implementationRun!)
  expect(fixture.latest(id).turns[0].method).toMatchObject({
    slot: 'implementation',
    presetRevision: 1,
    dispatched: [expect.any(String)]
  })
  await fixture.selectSkill('alternative')
  const workspace = await fixture.workspace()
  const methodPath = join(workspace, 'method/SKILL.md')
  expect(fixture.latest(id).turns[0].method!.selected[0].path).toBe(methodPath)
  const { skills } = await fixture.run({ action: 'listSkills', conversationId: id })
  expect(skills.map(({ path }) => path)).toContain(methodPath)

  await writeFile(join(workspace, 'retained-human-work.txt'), 'Keep this work')
  await writeFile(methodPath, '# Reviewed method revision 2')
  expect(
    await fixture.refusal({ action: 'send', conversationId: id, prompt: 'Continue' })
  ).toContain('changed')
  expect(fixture.latest(id).implementationRun!.id).toBe(prior.id)

  await fixture.selectSkill('method')
  fixture.executionBlocked = true
  expect(await fixture.refusal({ action: 'restartMethod', conversationId: id })).toContain(
    'blocks execution'
  )
  fixture.executionBlocked = false
  await fixture.run({ action: 'restartMethod', conversationId: id })
  const restarted = (await fixture.finished(id, 2)).implementationRun!
  expect(restarted.id).not.toBe(prior.id)
  expect(restarted.method!.selected[0].digest).not.toBe(prior.method!.selected[0].digest)
  expect((await fixture.workItem()).implementationRuns[0]).toMatchObject({
    id: prior.id,
    method: prior.method,
    status: 'cancelled'
  })
  expect(await readFile(join(workspace, 'retained-human-work.txt'), 'utf8')).toBe('Keep this work')
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('1')
})

test('implementation changes that are too large to show are reported', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()
  const oversized = join(workspace, 'oversized.txt')
  await writeFile(oversized, 'large line of text\n'.repeat(600_000))
  // A large new file is only named, so that the other changes can still be reviewed.
  const { diff } = await fixture.run({ action: 'implementationChanges', conversationId: id })
  expect(diff).toContain('new file: oversized.txt')
  expect(diff).not.toContain('large line of text')
  await fixture.git(['add', 'oversized.txt'], workspace)
  expect(await fixture.refusal({ action: 'implementationChanges', conversationId: id })).toContain(
    'Git returned too much data'
  )
  await fixture.git(['reset', '--', 'oversized.txt'], workspace)
  await rm(oversized)
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toEqual({
    ok: true,
    hasChanges: true,
    hasDiff: true
  })
  expect(await fixture.run({ action: 'implementationChanges', conversationId: id })).toMatchObject({
    hasChanges: true
  })
})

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
