import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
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
