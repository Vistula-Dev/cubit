import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { PersistedAppState } from '../../../src/main/persistence/PersistenceService.ts'
import type { StartTurnRequest } from '../../../src/main/providers/AgentRuntimeProcess.ts'
import {
  compactionUpdated,
  tokenReading,
  type ThreadContext
} from '../../../src/main/providers/threadContext.ts'
import { unknownThreadContext } from '../../../src/main/conversations/CompactionPolicy.ts'
import { promptTasks } from '../../../src/main/conversations/prompts/promptTasks.ts'
import { appendToTimeline } from '../../../src/main/workItems/WorkItemRuns.ts'
import type { ConversationMessage } from '../../../src/shared/conversations.ts'
import { emptySkillMethod } from '../../../src/shared/skillMethods.ts'
import { getSavedVersions } from '../../../src/shared/workItems/savedVersions.ts'
import {
  completeCurrentTurn,
  createFakeRuntime,
  type FakeRuntime
} from '../../support/fakeRuntime.ts'
import { ImplementationFixture } from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

const promptOf = ({ input }: StartTurnRequest): string =>
  input.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('')

const recordsOf = (prompt: string): Array<Record<string, unknown>> =>
  prompt
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))

interface StageRecord {
  /** Planning only names the accepted plan if it is among the records. */
  acceptedPlan: string | { version: number; proposedInTurn: string; content?: string } | null
  workItem: { name: string }
  workspace: { branch: string; head: string; changedFiles: string[] }
  checks: Array<{ name: string; outcome: string }>
  evidenceFile: string
}
const stageOf = (prompt: string): StageRecord =>
  recordsOf(prompt).find(({ stage }) => stage) as unknown as StageRecord

/** A Work Item whose agent is a scripted runtime that can lose its sessions. */
class StageFixture {
  readonly fixture: ImplementationFixture
  readonly runtime: FakeRuntime
  readonly lost = new Set<string>()
  context: ThreadContext = unknownThreadContext
  /** Handles the next Turns instead of completing them. */
  act?: (request: StartTurnRequest, turnId: string) => void
  compact: () => Promise<{ status: 'completed' }> = async () => ({ status: 'completed' })
  private threads = 0

  private constructor(fixture: ImplementationFixture) {
    this.fixture = fixture
    this.runtime = createFakeRuntime({
      context: () => this.context,
      compactThread: () => this.compact(),
      openThread: ({ threadId }) => {
        if (threadId && this.lost.has(threadId)) throw new Error('Thread not found')
        return { id: threadId ?? `thread-${++this.threads}` }
      },
      startTurn: (request, { startCalls }) => {
        const id = `turn-${startCalls.length}`
        const commit = promptOf(request).startsWith(promptTasks.commitMessage)
        setImmediate(() => {
          if (this.act && !commit) this.act(request, id)
          else this.complete(request, id, commit ? 'feat: Make the interface yellow' : 'Done')
        })
        return { id, status: 'inProgress' }
      }
    })
    this.runtime.process.listSkills = async (cwd) =>
      ['method', 'alternative'].map((name) => ({
        name,
        description: name,
        path: join(cwd, name, 'SKILL.md'),
        scope: 'repo' as const,
        enabled: true
      }))
    fixture.connect = async () => ({ process: this.runtime.process, model: 'test-model' })
  }

  static async open(t: TestContext): Promise<StageFixture> {
    const fixture = await ImplementationFixture.create()
    t.after(() => fixture.close())
    return new StageFixture(fixture)
  }

  /** The Turns that agents received, without the ones that only write commit messages. */
  get turns(): StartTurnRequest[] {
    return this.runtime.startCalls.filter(
      (call) => !promptOf(call).startsWith(promptTasks.commitMessage)
    )
  }

  get lastPrompt(): string {
    return promptOf(this.turns.at(-1)!)
  }

  complete({ threadId }: StartTurnRequest, turnId: string, text = 'Done'): void {
    completeCurrentTurn(this.runtime, threadId, turnId, text)
  }

  fail({ threadId }: StartTurnRequest, id: string, message: string): void {
    this.runtime.emit({
      method: 'turn/completed',
      params: { threadId, turn: { id, status: 'failed', error: { message } } }
    })
  }

  loseSession(): void {
    this.lost.add(this.turns.at(-1)!.threadId)
  }

  /** Implements the plan by writing one file, and gives the id of the Conversation. */
  async implement(): Promise<string> {
    const workspace = async (): Promise<string> => this.fixture.workspace()
    this.act = (request, id) =>
      void workspace().then((cwd) => {
        writeFileSync(join(cwd, 'yellow.txt'), 'yellow')
        this.complete(request, id, 'Wrote yellow.txt')
      })
    const id = await this.fixture.implement()
    this.act = undefined
    return id
  }

  async review(): Promise<string> {
    const id = await this.implement()
    this.act = (request, turnId) =>
      this.complete(
        request,
        turnId,
        'Finding: dates are wrong.\n<!-- cubit-review-changes: required -->'
      )
    const reviewId = await this.fixture.review(id)
    this.act = undefined
    return reviewId
  }

  /** Puts the Work Item in Planning with an estimate, a correction and an interrupted Turn. */
  async plan(): Promise<string> {
    const { fixture } = this
    await fixture.reopenWith((state) => withPlanning(state, fixture.planningId))
    return fixture.planningId
  }

  async head(): Promise<string> {
    return this.fixture.git(['rev-parse', 'HEAD'], await this.fixture.workspace())
  }
}

function withPlanning(state: PersistedAppState, planningId: string): PersistedAppState {
  const estimate = {
    difficulty: 'easy',
    modelCategory: 'balanced',
    reasoningEffort: 'low',
    rationale: 'Small change',
    uncertainty: 'low',
    missingContext: '',
    executionLimits: { wallClockMinutes: 30 }
  } as const
  return {
    ...state,
    workItems: state.workItems.map((item) => ({
      ...item,
      timeline: [
        ...appendToTimeline(
          { ...item, timeline: [] },
          { type: 'planning_started', description: 'Started.', payload: estimate }
        ).timeline,
        ...item.timeline
      ]
    })),
    conversations: state.conversations.map((record) => {
      if (record.id !== planningId) return record
      const [proposal] = record.turns
      const message = (role: 'user' | 'assistant', content: string): ConversationMessage => ({
        id: crypto.randomUUID(),
        role,
        content,
        createdAt: proposal.createdAt
      })
      return {
        ...record,
        provider: { threadId: 'planned', turnId: null },
        turns: [
          { ...proposal, startsContext: true },
          {
            ...proposal,
            id: crypto.randomUUID(),
            implementationPlan: undefined,
            messages: [
              message('user', 'Correction: keep the old theme too'),
              message('assistant', 'Which theme is the default?')
            ]
          },
          {
            ...proposal,
            id: crypto.randomUUID(),
            implementationPlan: undefined,
            status: 'interrupted' as const,
            method: { ...emptySkillMethod('planning'), dispatched: [] },
            messages: [message('user', 'Yellow is the default')]
          }
        ]
      }
    })
  }
}

const supported: ThreadContext = {
  ...unknownThreadContext,
  compaction: { automatic: 'supported', manual: 'supported', background: 'unknown' }
}

test('Planning that lost its session stays read-only and keeps its inputs and decisions', async (t) => {
  const stage = await StageFixture.open(t)
  const id = await stage.plan()
  stage.lost.add('planned')
  await stage.fixture.run({ action: 'retryPlanning', conversationId: id })
  await stage.fixture.finished(id, 4)

  assert.equal(stage.turns.length, 1)
  assert.equal(stage.turns[0].sandbox, 'read-only')
  assert.equal(stageOf(stage.lastPrompt).workItem.name, 'Yellow interface')
  assert.equal(stageOf(stage.lastPrompt).acceptedPlan, null)
  const records = recordsOf(stage.lastPrompt)
  assert.ok(records.some(({ implementationPlan }) => implementationPlan))
  assert.deepEqual(
    records.flatMap(({ content }) => (content ? [content] : [])),
    ['Correction: keep the old theme too', 'Which theme is the default?', 'Yellow is the default']
  )
  assert.equal(await stage.fixture.lifecycle(), 'planning')
})

test('Planning names the accepted plan to a new session', async (t) => {
  const stage = await StageFixture.open(t)
  const id = await stage.plan()
  await stage.implement()
  const sent = stage.turns.length
  stage.lost.add('planned')
  await stage.fixture.run({ action: 'retryPlanning', conversationId: id })
  await stage.fixture.finished(id, 4)
  assert.equal(stage.turns.length, sent + 1)
  // The plan itself is among the records, so it is not repeated.
  assert.deepEqual(stageOf(stage.lastPrompt).acceptedPlan, {
    version: 1,
    proposedInTurn: stage.fixture.proposalId
  })
})

test('Planning waits for a native compaction and sends its Turn once', async (t) => {
  const stage = await StageFixture.open(t)
  const id = await stage.plan()
  stage.context = supported
  // The harness starts to compact at the end of this Turn.
  stage.act = (request, turnId) => {
    stage.runtime.emit(compactionUpdated('planned', 'automatic', { status: 'started' }))
    stage.complete(request, turnId)
  }
  const send = { action: 'send', conversationId: id, permission: 'restricted' } as const
  await stage.fixture.run({ ...send, prompt: 'Go on' })
  await stage.fixture.finished(id, 4)
  stage.act = undefined
  const next = stage.fixture.run({ ...send, prompt: 'And then' })
  await waitFor(() => stage.fixture.latest(id).turns.length === 5)
  assert.equal(stage.turns.length, 1)
  stage.runtime.emit(compactionUpdated('planned', 'automatic', { status: 'completed' }))
  await next
  await stage.fixture.finished(id, 5)
  assert.equal(stage.turns.length, 2)
  assert.equal(stage.turns[1].threadId, 'planned')
  assert.equal(stage.turns[1].sandbox, 'read-only')
  assert.equal(stage.lastPrompt, 'And then')
  assert.equal(stage.runtime.compactCalls.length, 0)
})

test('an Implementation that lost its session continues the revised plan in the same Workspace', async (t) => {
  const stage = await StageFixture.open(t)
  const { fixture } = stage
  const id = await stage.implement()
  await fixture.run({
    action: 'acceptPlan',
    conversationId: fixture.planningId,
    proposalId: await fixture.proposePlan('\n\nRevised: use amber.')
  })
  await fixture.finished(id, 2)
  const workspace = await fixture.workspace()
  const worktrees = await fixture.git(['worktree', 'list'])
  const [before] = (await fixture.workItem()).implementationRuns
  const head = await stage.head()

  stage.loseSession()
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'Continue',
    permission: 'alwaysAsk'
  })
  await fixture.finished(id, 3)

  assert.equal(stage.turns.length, 3)
  assert.equal(stage.turns[2].cwd, workspace)
  assert.equal(stage.turns[2].sandbox, 'workspace-write')
  assert.equal(stage.turns[2].approvalPolicy, 'untrusted')
  const state = stageOf(stage.lastPrompt)
  assert.match(String(state.acceptedPlan), /Revised: use amber\.$/)
  assert.equal(state.workspace.head, head)
  assert.deepEqual(state.workspace.changedFiles, ['yellow.txt'])
  assert.ok(stage.lastPrompt.endsWith('Current request:\nContinue'))

  const item = await fixture.workItem()
  assert.deepEqual(
    item.implementationRuns.map(({ id: run }) => run),
    [before.id]
  )
  assert.equal(await stage.head(), head)
  assert.equal(await fixture.git(['worktree', 'list']), worktrees)
  assert.equal(getSavedVersions(item.timeline).length, 1)
})

test('an Implementation whose branch changed pauses instead of guessing', async (t) => {
  const stage = await StageFixture.open(t)
  const { fixture } = stage
  const id = await stage.implement()
  const workspace = await fixture.workspace()
  const branch = await fixture.git(['branch', '--show-current'], workspace)
  await fixture.git(['switch', '-c', 'elsewhere'], workspace)
  stage.loseSession()
  const send = {
    action: 'send',
    conversationId: id,
    prompt: 'Continue',
    permission: 'allowAll'
  } as const
  assert.match(await fixture.refusal(send), new RegExp(`on elsewhere. Return to ${branch}`))
  await fixture.finished(id, 2)
  assert.equal(stage.turns.length, 1)

  await fixture.git(['switch', branch], workspace)
  await fixture.run({ action: 'retryImplementation', conversationId: id })
  await fixture.finished(id, 3)
  assert.equal(stage.turns.length, 2)
  assert.equal(stageOf(stage.lastPrompt).workspace.branch, branch)
  assert.ok(recordsOf(stage.lastPrompt).some(({ content }) => content === 'Continue'))
})

test('a branch change during a compaction stops the Turn before it is sent', async (t) => {
  const stage = await StageFixture.open(t)
  const { fixture } = stage
  const id = await stage.implement()
  const workspace = await fixture.workspace()
  stage.context = { ...supported, maximum: tokenReading(20_000), used: tokenReading(19_000) }
  stage.compact = async () => {
    await fixture.git(['switch', '-c', 'elsewhere'], workspace)
    stage.context = supported
    return { status: 'completed' }
  }
  assert.match(
    await fixture.refusal({
      action: 'send',
      conversationId: id,
      prompt: 'Continue',
      permission: 'allowAll'
    }),
    /left the branch/
  )
  assert.equal(stage.turns.length, 1)
  assert.equal(stage.runtime.compactCalls.length, 1)
  assert.equal(fixture.slot, null)
})

test('stopping an Implementation during a compaction sends nothing and frees its slot', async (t) => {
  const stage = await StageFixture.open(t)
  const { fixture } = stage
  const id = await stage.implement()
  const head = await stage.head()
  stage.context = { ...supported, maximum: tokenReading(20_000), used: tokenReading(19_000) }
  const compaction = Promise.withResolvers<{ status: 'completed' }>()
  stage.compact = () => compaction.promise
  const sending = fixture.service.request({
    action: 'send',
    conversationId: id,
    prompt: 'Continue',
    permission: 'allowAll'
  })
  await waitFor(() => stage.runtime.compactCalls.length === 1)
  const stopping = fixture.run({ action: 'stop', conversationId: id })
  compaction.resolve({ status: 'completed' })
  await Promise.all([sending, stopping])
  await fixture.finished(id, 2)
  assert.equal(stage.turns.length, 1)
  assert.equal(await stage.head(), head)
})

test('partial writes and an open approval are never repeated or granted by recovery', async (t) => {
  const stage = await StageFixture.open(t)
  const { fixture } = stage
  const id = await stage.implement()
  const workspace = await fixture.workspace()
  stage.act = (request, turnId) => {
    const ids = { threadId: request.threadId, turnId }
    writeFileSync(join(workspace, 'partial.txt'), 'half')
    stage.runtime.emit({
      method: 'item/commandExecution/requestApproval',
      id: 'approval',
      params: { ...ids, itemId: 'publish', command: 'pnpm migrate', cwd: workspace }
    })
    stage.fail(request, turnId, 'Thread not found')
  }
  const send = { action: 'send', conversationId: id, permission: 'alwaysAsk' } as const
  await fixture.run({ ...send, prompt: 'Migrate' })
  const failed = await fixture.finished(id, 2)
  assert.equal(failed.status, 'failed')
  assert.equal(stage.turns.length, 2)
  assert.equal(
    failed.turns[1].activities.find(({ type }) => type === 'permission')?.status,
    'expired'
  )

  // Closing the application must not lose what is known about the interrupted work.
  await fixture.reopenWith((state) => state)
  stage.act = undefined
  stage.loseSession()
  await fixture.run({ action: 'retryImplementation', conversationId: id })
  const retried = await fixture.finished(id, 3)
  assert.equal(stage.turns.length, 3)
  assert.equal(
    recordsOf(stage.lastPrompt).find(({ action }) => action === 'permission')?.outcome,
    'expired'
  )
  assert.ok(stageOf(stage.lastPrompt).workspace.changedFiles.includes('partial.txt'))
  assert.match(stage.lastPrompt, /do not repeat an action that already took effect/)
  assert.equal(readFileSync(join(workspace, 'partial.txt'), 'utf8'), 'half')
  assert.equal(retried.turns[2].activities.length, 0)
})

test('a Review that lost its session gets current evidence and keeps its findings', async (t) => {
  const stage = await StageFixture.open(t)
  const { fixture } = stage
  const reviewId = await stage.review()
  const opening = /complete review context at (".*?")/.exec(stage.lastPrompt)![1]
  const head = await stage.head()
  stage.loseSession()
  let evidence: { results: unknown[]; standards: Array<{ content: string }> } | undefined
  stage.act = (request, turnId) => {
    evidence = JSON.parse(readFileSync(stageOf(promptOf(request)).evidenceFile, 'utf8'))
    stage.complete(request, turnId, 'Still wrong.\n<!-- cubit-review-changes: required -->')
  }
  const sent = stage.turns.length
  await fixture.run({
    action: 'send',
    conversationId: reviewId,
    prompt: 'Look again',
    permission: 'allowAll'
  })
  await fixture.finished(reviewId, 2)

  assert.equal(stage.turns.length, sent + 1)
  const prompt = stage.lastPrompt
  assert.ok(!prompt.includes(opening))
  assert.deepEqual(
    stageOf(prompt).checks.map(({ name, outcome }) => [name, outcome]),
    [
      ['Pass', 'pass'],
      ['Fail', 'fail']
    ]
  )
  assert.match(prompt, /Finding: dates are wrong/)
  assert.equal(evidence?.results.length, 2)
  assert.equal(evidence?.standards[0].content, 'Use project standards.')
  await waitFor(() => !existsSync(stageOf(prompt).evidenceFile))

  const item = await fixture.workItem()
  assert.equal(item.timeline.filter(({ type }) => type === 'checks_started').length, 1)
  assert.equal(item.reviewRuns.length, 1)
  assert.equal(item.reviewRuns[0].stageResult, null)
  assert.equal(await stage.head(), head)
  assert.equal(await fixture.lifecycle(), 'review')

  // The findings still return to the same implementation.
  stage.act = undefined
  const { conversation } = await fixture.run({
    action: 'applyReviewChanges',
    conversationId: reviewId,
    prompt: 'Fix the dates'
  })
  assert.equal(conversation!.purpose, 'implementation')
  await fixture.finished(conversation!.id, 2)
  assert.equal(await fixture.lifecycle(), 'implementing')
})

test('Review evidence is written again after a compaction', async (t) => {
  const stage = await StageFixture.open(t)
  const { fixture } = stage
  const reviewId = await stage.review()
  const workspace = await fixture.workspace()
  stage.context = { ...supported, maximum: tokenReading(40_000), used: tokenReading(39_000) }
  stage.compact = async () => {
    writeFileSync(join(workspace, 'AGENTS.md'), 'Use newer standards.')
    stage.context = supported
    return { status: 'completed' }
  }
  let evidence = ''
  stage.act = (request, turnId) => {
    const path = /historical diffs\): (".*?")/.exec(promptOf(request))![1]
    evidence = readFileSync(JSON.parse(path), 'utf8')
    stage.complete(request, turnId)
  }
  await fixture.run({
    action: 'send',
    conversationId: reviewId,
    prompt: 'Look again',
    permission: 'allowAll'
  })
  await fixture.finished(reviewId, 2)
  assert.match(evidence, /Use newer standards/)
  assert.equal(stage.runtime.compactCalls.length, 1)
})
