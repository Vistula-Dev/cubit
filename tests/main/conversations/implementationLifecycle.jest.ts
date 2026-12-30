import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAcceptedPlans } from '../../../src/shared/workItems/planning.ts'
import { getSavedVersions } from '../../../src/shared/workItems/savedVersions.ts'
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
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toMatchObject({
    status: { state: 'ready' },
    changeSet: {
      files: [
        { path: 'implementation.txt', group: 'new', uncommitted: false },
        { path: 'second.txt', group: 'new', uncommitted: false }
      ]
    }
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

test('accepted changes stay listed when there is nothing new to accept', async () => {
  const id = await fixture.implement()
  await fixture.review(id)
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toMatchObject({
    status: { state: 'none' },
    changeSet: { files: [{ path: 'implementation.txt', group: 'accepted' }] }
  })
})

test('a worktree on another branch can be switched back only once it is clean', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()
  const recorded = (await fixture.workItem()).workspace!.branch
  const status = (): Promise<unknown> =>
    fixture.run({ action: 'implementationStatus', conversationId: id })
  const switchBack = { action: 'returnToWorkItemBranch', conversationId: id } as const
  // The branch need not contain the base, which other actions require.
  await fixture.git(['checkout', '--orphan', 'experiment'], workspace)
  await fixture.git(['commit', '-m', 'Unrelated'], workspace)
  await writeFile(join(workspace, 'unsaved.txt'), 'unsaved')
  expect(await status()).toMatchObject({
    status: {
      state: 'unavailable',
      otherBranch: {
        current: 'experiment',
        recorded,
        blocker: 'Commit or move 1 changed file on experiment first.'
      }
    }
  })
  expect(await fixture.refusal(switchBack)).toContain('Commit or move')
  expect(await fixture.git(['branch', '--show-current'], workspace)).toBe('experiment')
  expect(await readFile(join(workspace, 'unsaved.txt'), 'utf8')).toBe('unsaved')

  await rm(join(workspace, 'unsaved.txt'))
  expect(await status()).toMatchObject({ status: { otherBranch: { blocker: null } } })
  await fixture.run(switchBack)
  expect(await fixture.git(['branch', '--show-current'], workspace)).toBe(recorded)
  expect(await status()).toMatchObject({ status: { state: 'ready' } })
})

test('switching back never replaces an ignored file or leaves commits without a branch', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()
  const switchBack = { action: 'returnToWorkItemBranch', conversationId: id } as const
  await fixture.git(['switch', '-c', 'experiment', 'HEAD~1'], workspace)
  await writeFile(join(workspace, '.gitignore'), 'implementation.txt\n')
  await fixture.git(['add', '.'], workspace)
  await fixture.git(['commit', '-m', 'Ignore'], workspace)
  await writeFile(join(workspace, 'implementation.txt'), 'only copy')
  expect(await fixture.refusal(switchBack)).toContain('Could not switch back')
  expect(await readFile(join(workspace, 'implementation.txt'), 'utf8')).toBe('only copy')

  await fixture.git(['checkout', '--detach'], workspace)
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toMatchObject({
    status: { state: 'unavailable', reason: expect.stringContaining('not on a branch') }
  })
  expect(await fixture.refusal(switchBack)).toContain('not on a branch')
})

test('a missing worktree folder makes changes unavailable until it returns', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()
  await rename(workspace, `${workspace}-moved`)
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toEqual({
    ok: true,
    changeSet: null,
    status: { state: 'unavailable', reason: expect.stringContaining('moved, renamed or deleted') }
  })
  await rename(`${workspace}-moved`, workspace)
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toMatchObject({
    status: { state: 'ready' }
  })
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

test('summary of a stopped Run describes kept work, attachments, skill changes, restart approvals, and stale windows', async () => {
  const id = await fixture.implement()
  const runId = fixture.latest(id).implementationRun!.id
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'fail turn',
    permission: 'allowSafe',
    attachments: [
      {
        name: 'spec.txt',
        mimeType: 'text/plain',
        data: Buffer.from('Attachment details').toString('base64')
      }
    ]
  })
  const failed = await fixture.finished(id, 2)
  expect(failed.status).toBe('failed')
  const failedTurnId = failed.turns.at(-1)!.id

  // Opening the summary starts nothing and changes nothing.
  const beforeWorkItem = await fixture.workItem()
  const { summary } = await fixture.run({
    action: 'retrySummary',
    conversationId: id,
    mode: 'resume'
  })
  expect(summary).toMatchObject({
    mode: 'resume',
    stage: 'implementation',
    expectedTurnId: failedTurnId,
    available: true,
    blockers: [],
    workspaceChangesNote: 'Files changed so far are kept.',
    history: { retainedTurns: 2, continuesRun: true },
    attachments: { files: ['spec.txt'], resent: false },
    model: { label: 'test-model', available: true, reason: null },
    method: { label: 'method', skills: ['method'], changes: [], available: true, reason: null },
    branch: { name: 'cubit/yellow-interface', available: true, reason: null },
    accessLevel: { permission: 'allowSafe', label: 'Allow safe' },
    timeLimit: { wallClockMinutes: 90, restartsPerTurn: true }
  })
  expect(summary.timeLimit.label).toContain('90 minutes')
  expect(summary.approvals.message).toContain('Allow for Run')
  expect(summary.approvals.status).not.toBe('lostAfterRestart')
  expect(fixture.slot).toBeNull()
  expect(fixture.latest(id).turns).toHaveLength(2)
  expect((await fixture.workItem()).implementationRuns).toEqual(beforeWorkItem.implementationRuns)

  // Editing the pinned skill blocks Resume and lists the changed skill under Restart with current skills.
  const workspace = await fixture.workspace()
  const methodPath = join(workspace, 'method', 'SKILL.md')
  const originalSkill = await readFile(methodPath, 'utf8')
  await writeFile(methodPath, '# Updated implementation skill')
  const blockedResume = (
    await fixture.run({ action: 'retrySummary', conversationId: id, mode: 'resume' })
  ).summary
  expect(blockedResume.available).toBe(false)
  expect(blockedResume.method.available).toBe(false)
  expect(blockedResume.method.changes).toEqual([{ name: 'method', kind: 'updated' }])
  expect(blockedResume.blockers.join(' ')).toContain('method')

  const restartSummary = (
    await fixture.run({ action: 'retrySummary', conversationId: id, mode: 'restartMethod' })
  ).summary
  expect(restartSummary.available).toBe(true)
  expect(restartSummary.history.continuesRun).toBe(false)
  expect(restartSummary.method.changes).toEqual([{ name: 'method', kind: 'updated' }])
  await writeFile(methodPath, originalSkill)

  // After a restart of Cubit, earlier approvals no longer apply.
  await fixture.reopenWith((state) => state)
  const afterRestart = (
    await fixture.run({ action: 'retrySummary', conversationId: id, mode: 'resume' })
  ).summary
  expect(afterRestart.approvals.status).toBe('lostAfterRestart')
  expect(afterRestart.approvals.message).toContain('Earlier approvals no longer apply')

  // An unavailable model is named and disables Resume.
  await fixture.reopenWith((state) => ({
    ...state,
    workItems: state.workItems.map((item) => ({
      ...item,
      implementationRuns: item.implementationRuns.map((run) => ({
        ...run,
        profile: {
          ...run.profile,
          target: { providerId: 'codex', modelId: 'retired-model', effort: null }
        }
      }))
    }))
  }))
  const unavailableModel = (
    await fixture.run({ action: 'retrySummary', conversationId: id, mode: 'resume' })
  ).summary
  expect(unavailableModel.available).toBe(false)
  expect(unavailableModel.model.available).toBe(false)
  expect(unavailableModel.model.label).toContain('retired-model')
  expect(unavailableModel.blockers.join(' ')).toContain('retired-model')

  // Restore the available target and resume once; a stale window cannot start a second Turn.
  await fixture.reopenWith((state) => ({
    ...state,
    workItems: state.workItems.map((item) => ({
      ...item,
      implementationRuns: item.implementationRuns.map((run) => ({
        ...run,
        profile: { ...run.profile, target }
      }))
    }))
  }))
  await fixture.run({
    action: 'retryImplementation',
    conversationId: id,
    expectedTurnId: failedTurnId
  })
  const resumed = await fixture.finished(id, 3)
  expect(resumed.status).toBe('completed')
  expect(resumed.turns[2].runId).toBe(runId)
  expect((await fixture.workItem()).implementationRuns).toHaveLength(1)
  expect(
    await fixture.refusal({
      action: 'retryImplementation',
      conversationId: id,
      expectedTurnId: failedTurnId
    })
  ).toContain('cannot be retried')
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

test('a queued message runs at its own level without replacing a later choice', async () => {
  const id = await fixture.implement()
  await fixture.run({ action: 'send', conversationId: id, prompt: 'wait to stop' })
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'queued change',
    permission: 'allowSafe'
  })
  await fixture.run({ action: 'stop', conversationId: id })
  await fixture.finished(id, 2)
  await fixture.run({ action: 'selectPermission', conversationId: id, permission: 'alwaysAsk' })

  await fixture.run({ action: 'resumeQueue', conversationId: id })

  expect((await fixture.finished(id, 3)).turns[2].permission).toBe('allowSafe')
  expect(fixture.latest(id).permission).toBe('alwaysAsk')
})
