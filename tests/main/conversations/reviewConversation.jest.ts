import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { reviewEvidence } from '../../../src/main/integrations/github/publishableWork.ts'
import {
  ImplementationFixture,
  otherTarget,
  reviewChecks,
  target
} from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

let fixture: ImplementationFixture

beforeEach(async () => {
  fixture = await ImplementationFixture.create()
})
afterEach(() => fixture.close())
jest.setTimeout(45_000)

test('unresolved Review findings become a new implementation Turn', async () => {
  const id = await fixture.implement()
  const reviewId = await fixture.review(id)
  const followUp = { action: 'send', conversationId: reviewId, permission: 'allowAll' } as const
  await fixture.run({ ...followUp, prompt: 'All findings resolved' })
  await fixture.finished(reviewId, 2)
  expect(
    await fixture.refusal({ action: 'generateReviewChanges', conversationId: reviewId })
  ).toContain('no unresolved')
  expect(
    await fixture.refusal({
      action: 'applyReviewChanges',
      conversationId: reviewId,
      prompt: 'Do not start'
    })
  ).toContain('no unresolved')

  await fixture.run({ ...followUp, prompt: 'Fix review finding', branch: 'cubit/yellow-interface' })
  await fixture.finished(reviewId, 3)
  expect(
    await fixture.run({ action: 'generateReviewChanges', conversationId: reviewId })
  ).toMatchObject({
    implementationChangePrompt:
      'Resolve the outstanding review findings and verify the configured checks.'
  })
  expect(fixture.latest(id).turns).toHaveLength(1)
  expect(fixture.slot).toBeNull()

  const prompt = 'Edited post-review prompt: fix only the selected finding.'
  expect(
    await fixture.run({ action: 'applyReviewChanges', conversationId: reviewId, prompt })
  ).toMatchObject({ conversation: { id } })
  expect((await fixture.finished(id, 2)).turns.at(-1)!.prompt).toBe(prompt)
  expect(await readFile(join(await fixture.workspace(), 'implementation.txt'), 'utf8')).toBe(
    'post-review yellow'
  )
  expect(await fixture.refusal({ action: 'retryReview', conversationId: reviewId })).toContain(
    'Accept implementation'
  )
})

test('Review follow-ups use the chosen permission and never run restricted', async () => {
  const reviewId = await fixture.review(await fixture.implement())
  const followUp = {
    action: 'send',
    conversationId: reviewId,
    prompt: 'Report approval policy'
  } as const
  expect(await fixture.refusal({ ...followUp, permission: 'restricted' })).toContain(
    'workspace-write access'
  )
  expect(
    await fixture.refusal({ ...followUp, permission: 'allowAll', branch: 'another-branch' })
  ).toContain('stay on the Work Item branch')
  for (const [turns, permission, policy] of [
    [2, 'alwaysAsk', 'untrusted'],
    [3, 'allowAll', 'never']
  ] as const) {
    await fixture.run({ ...followUp, permission })
    const { assistantText } = (await fixture.finished(reviewId, turns)).turns.at(-1)!
    expect(assistantText).toBe(`Approval: ${policy}`)
  }
})

test('a finished Review can run again', async () => {
  const reviewId = await fixture.review(await fixture.implement())
  const [first] = (await fixture.workItem()).reviewRuns
  await fixture.run({ action: 'retryReview', conversationId: reviewId })
  await fixture.finished(reviewId, 2)
  const runs = (await fixture.workItem()).reviewRuns
  expect(runs).toHaveLength(2)
  expect(runs[0]).toMatchObject({ id: first.id, status: 'completed' })
  expect(fixture.latest(reviewId).reviewRun!.id).toBe(runs[1].id)
})

test('stopping a Review during its checks leaves it ready to retry', async () => {
  const id = await fixture.implement()
  const marker = join(await fixture.workspace(), '..', `check-${crypto.randomUUID()}`)
  const script = `node -e "require('fs').writeFileSync(${JSON.stringify(marker).replaceAll('"', "'")}, ''); setTimeout(() => {}, 60000)"`
  await fixture.setChecks([{ id: crypto.randomUUID(), name: 'Wait', script }])
  const { conversation } = await fixture.run({
    action: 'finishImplementation',
    conversationId: id,
    target
  })
  const reviewId = conversation!.id
  await waitFor(() => existsSync(marker))
  await fixture.run({ action: 'stop', conversationId: reviewId })
  await waitFor(() => fixture.slot === null)
  await rm(marker)
  const [stopped] = (await fixture.workItem()).reviewRuns
  expect(stopped.status).not.toBe('completed')
  expect(fixture.latest(reviewId).turns).toHaveLength(0)

  await fixture.setChecks(reviewChecks)
  await waitFor(
    async () =>
      (await fixture.service.request({ action: 'retryReview', conversationId: reviewId })).ok
  )
  expect((await fixture.finished(reviewId, 1)).status).toBe('completed')
})

test('Review cannot be prepared when its checks change files', async () => {
  const id = await fixture.implement()
  await fixture.setChecks([
    ...reviewChecks,
    {
      id: crypto.randomUUID(),
      name: 'Generate',
      script: `node -e "require('fs').writeFileSync('generated.txt', String(process.hrtime.bigint()))"`
    }
  ])
  const reviewId = await fixture.review(id)
  expect(await fixture.refusal({ action: 'finalizeReview', conversationId: reviewId })).toContain(
    'Checks changed files'
  )
  expect(await fixture.lifecycle()).toBe('review')
  expect(fixture.slot).toBeNull()
})

test.each(['finalizeReview', 'completeReview'] as const)(
  '%s uses the same timestamp for the prepared event and Review result',
  async (action) => {
    const reviewId = await fixture.review(await fixture.implement())
    const original = Date.prototype.toISOString
    let tick = 0
    const clock = jest
      .spyOn(Date.prototype, 'toISOString')
      .mockImplementation(() => original.call(new Date(Date.UTC(2026, 0, 1) + tick++)))
    try {
      await fixture.run({ action, conversationId: reviewId })
    } finally {
      clock.mockRestore()
    }
    const state = await fixture.state()
    const item = state.workItems[0]
    const prepared = item.timeline.findLast(({ type }) => type === 'review_prepared')
    expect(prepared).toBeDefined()
    expect(prepared!.timestamp).toBe(item.reviewRuns.at(-1)!.stageResult!.acceptedAt)
    expect(reviewEvidence(item, state.conversations)).toMatchObject({
      required: false,
      reviewedCommit: prepared!.payload.commit
    })
    expect(fixture.publicationChanges).toBe(action === 'finalizeReview' ? 1 : 0)
    if (action === 'completeReview')
      expect(item.timeline.findLast(({ type }) => type === 'task_completed')?.timestamp).toBe(
        prepared!.timestamp
      )
  }
)

test('completing Review merges it locally unless the Project uses GitHub', async () => {
  const id = await fixture.implement()
  const reviewId = await fixture.review(id)
  await fixture.run({
    action: 'send',
    conversationId: reviewId,
    prompt: 'Fix review finding',
    permission: 'allowAll'
  })
  await fixture.finished(reviewId, 2)
  const workspace = await fixture.workspace()
  await fixture.git(['remote', 'add', 'origin', 'git@github.com:owner/repo.git'])
  expect(await fixture.refusal({ action: 'completeReview', conversationId: reviewId })).toContain(
    'GitHub remote'
  )
  await fixture.run({ action: 'finalizeReview', conversationId: reviewId })
  expect(await fixture.git(['show', 'HEAD:review-fix.txt'], workspace)).toBe('fixed during review')
  expect(await fixture.git(['status', '--porcelain'], workspace)).toBe('')

  await fixture.git(['remote', 'set-url', 'origin', 'https://gitlab.com/owner/repo.git'])
  await fixture.run({ action: 'completeReview', conversationId: reviewId })
  expect(await fixture.git(['show', 'HEAD:review-fix.txt'])).toBe('fixed during review')
  expect(await fixture.lifecycle()).toBe('completed')

  // A plan accepted after completion continues the original Run, so its model stays.
  const continued = await fixture.run({
    action: 'acceptPlan',
    conversationId: fixture.planningId,
    proposalId: await fixture.proposePlan('\n\nUse a new model.'),
    target: otherTarget
  })
  expect(continued.conversation!.id).toBe(id)
  await fixture.finished(id, 2)
  expect(
    (await fixture.workItem()).implementationRuns.map(({ profile }) => profile.target)
  ).toEqual([target])
})
