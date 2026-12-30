import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImplementationFixture, reviewChecks } from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

let fixture: ImplementationFixture

beforeEach(async () => {
  fixture = await ImplementationFixture.create()
})
afterEach(() => fixture.close())
jest.setTimeout(45_000)

test('unresolved Review findings become a new implementation Turn', async () => {
  await fixture.setChecks([reviewChecks[0]])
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

test('failed checks and pull request conflicts allow change requests without findings', async () => {
  const id = await fixture.implement()
  const reviewId = await fixture.review(id)
  const followUp = { action: 'send', conversationId: reviewId, permission: 'allowAll' } as const
  await fixture.run({ ...followUp, prompt: 'All findings resolved' })
  await fixture.finished(reviewId, 2)
  expect(
    await fixture.run({ action: 'generateReviewChanges', conversationId: reviewId })
  ).toMatchObject({
    implementationChangePrompt:
      'Resolve the outstanding review findings and verify the configured checks.'
  })

  await fixture.setChecks([reviewChecks[0]])
  await fixture.run({ action: 'retryReview', conversationId: reviewId })
  await fixture.finished(reviewId, 3)
  await fixture.run({ ...followUp, prompt: 'All findings resolved' })
  await fixture.finished(reviewId, 4)
  expect(
    await fixture.refusal({ action: 'generateReviewChanges', conversationId: reviewId })
  ).toContain('no unresolved')

  fixture.pullRequestConflict = true
  expect(
    await fixture.run({ action: 'generateReviewChanges', conversationId: reviewId })
  ).toMatchObject({
    implementationChangePrompt:
      'Resolve the pull request merge conflicts and verify the configured checks.'
  })
  expect(
    await fixture.run({
      action: 'applyReviewChanges',
      conversationId: reviewId,
      prompt: 'Edited post-review prompt: resolve pull request merge conflicts.'
    })
  ).toMatchObject({ conversation: { id } })
  await fixture.finished(id, 2)
})

test('cancelled change-request drafting stops the model Turn and releases the Run slot', async () => {
  const id = await fixture.implement()
  const reviewId = await fixture.review(id)
  const followUp = { action: 'send', conversationId: reviewId, permission: 'allowAll' } as const
  await fixture.run({ ...followUp, prompt: 'Hold change prompt draft' })
  await fixture.finished(reviewId, 2)

  const pendingDraft = fixture.service.request({
    action: 'generateReviewChanges',
    conversationId: reviewId
  })
  await waitFor(() => (fixture.slot ? true : null))
  expect(await fixture.run({ action: 'cancelReviewChanges', conversationId: reviewId })).toEqual({
    ok: true
  })
  const cancelledReply = await pendingDraft
  expect(cancelledReply).toMatchObject({
    ok: false,
    error: expect.stringContaining('cancelled')
  })
  expect(fixture.slot).toBeNull()
  expect(fixture.latest(id).turns).toHaveLength(1)
  expect(await fixture.run({ action: 'cancelReviewChanges', conversationId: reviewId })).toEqual({
    ok: true
  })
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
