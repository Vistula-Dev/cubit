import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImplementationFixture, reviewChecks } from '../../support/implementationFixture.ts'
import { currentVerdict } from '../../../src/shared/workItems/reviewVerdict.ts'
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

test('a worktree that moved asks before Implementation or Review uses it', async () => {
  const workItemBranch = 'cubit/yellow-interface'
  const id = await fixture.implement()
  const workspace = await fixture.workspace()
  const branch = (): Promise<string> => fixture.git(['branch', '--show-current'], workspace)
  const message = {
    action: 'send',
    prompt: 'Continue',
    permission: 'allowAll',
    branch: workItemBranch,
    checkoutBranch: workItemBranch
  } as const
  const moved = {
    ok: false,
    refusal: { kind: 'confirmBranch', moved: true, branch: workItemBranch }
  }

  // Shares no work with the Work Item.
  await fixture.git(['switch', '--orphan', 'elsewhere'], workspace)
  await fixture.git(['commit', '--allow-empty', '-m', 'Elsewhere'], workspace)
  const run = (await fixture.workItem()).implementationRuns
  expect(await fixture.service.request({ ...message, conversationId: id })).toMatchObject({
    ...moved,
    refusal: { ...moved.refusal, currentBranch: 'elsewhere', canContinue: false }
  })
  expect(await branch()).toBe('elsewhere')
  expect((await fixture.workItem()).implementationRuns).toEqual(run)
  await fixture.run({ ...message, conversationId: id, checkoutBranch: 'elsewhere' })
  await fixture.finished(id, 2)
  expect(await branch()).toBe(workItemBranch)

  const reviewId = await fixture.review(id)
  await fixture.git(['switch', '-c', 'experiment'], workspace)
  const { reviewRuns, timeline } = await fixture.workItem()
  expect(await fixture.service.request({ ...message, conversationId: reviewId })).toMatchObject({
    ...moved,
    refusal: { ...moved.refusal, currentBranch: 'experiment', canContinue: false }
  })
  expect(await branch()).toBe('experiment')
  expect(await fixture.workItem()).toMatchObject({ reviewRuns, timeline })
  await fixture.run({ ...message, conversationId: reviewId, checkoutBranch: 'experiment' })
  await fixture.finished(reviewId, 2)
  expect(await branch()).toBe(workItemBranch)
})

test('the verdict is saved on the Review Turn with the state of the worktree', async () => {
  const reviewId = await fixture.review(await fixture.implement())
  const current = async (): Promise<ReturnType<typeof currentVerdict>> =>
    currentVerdict(await fixture.workItem(), fixture.latest(reviewId))
  const cwd = await fixture.workspace()
  expect(await current()).toMatchObject({
    outcome: 'changesNeeded',
    commit: await fixture.git(['rev-parse', 'HEAD'], cwd),
    tree: expect.stringMatching(/^[a-f0-9]{40}$/)
  })

  const followUp = { action: 'send', conversationId: reviewId, permission: 'allowAll' } as const
  await fixture.run({ ...followUp, prompt: 'All findings resolved' })
  await fixture.finished(reviewId, 2)
  expect(await current()).toMatchObject({ outcome: 'noChangesNeeded' })

  await fixture.run({ action: 'retryReview', conversationId: reviewId })
  await fixture.finished(reviewId, 3)
  expect(await current()).toMatchObject({ outcome: 'changesNeeded' })
  const saved = (await fixture.state()).conversations.find(({ id }) => id === reviewId)!
  expect(currentVerdict(await fixture.workItem(), saved)).toEqual(await current())
})
