import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promptTasks } from '../../src/main/conversations/prompts/promptTasks.ts'
import { reviewConversationInstructions } from '../../src/main/conversations/prompts/reviewConversationPrompt.ts'
import { FakeRefusal, send, serveFakeCodex, type FakeTurn } from '../../tests/support/fakeCodex.ts'
import { difficultyProposal } from '../../tests/support/fakes/difficultyProposal.ts'
import {
  draftBreakdown,
  draftSpecification,
  evidenceFor,
  latestUserMessage,
  projectDefaults,
  type IdeaEvidence
} from '../../tests/support/fakes/ideaReplies.ts'

const home = process.env.USERPROFILE!
const skillPath = (name: string): string => join(home, 'skills', name, 'SKILL.md')
const citation = (...sources: string[]): string =>
  `\uE200${['cite', ...sources].join('\uE202')}\uE201`
const citedSources = citation('turn0search0', 'turn0search1')
const citationAnswer = `Search evidence ${citedSources} and ${citation('turn0search2')}.\n\n\`${citedSources}\``

function searchResults(): object[] {
  let origin = 'https://example.com'
  try {
    origin = readFileSync(join(home, 'citation-icon-origin'), 'utf8')
  } catch {
    // Only the citation tests serve their own icons.
  }
  return [
    {
      ref_id: 'turn0search0',
      title: 'First source with a very long title that should be truncated in the citation pill',
      url: `${origin}/first`
    },
    { ref_id: 'turn0search1', title: 'Second source', url: 'http://127.0.0.1:1/second' },
    { ref_id: 'turn0search2', title: 'Unsafe source', url: 'javascript:alert(1)' }
  ]
}

const searchItem = (): Record<string, unknown> => ({
  type: 'webSearch',
  id: 'web-search',
  results: searchResults()
})

function skillReference(name: string): string {
  const identity = createHash('sha256')
    .update(JSON.stringify(['repo', skillPath(name)]))
    .digest('hex')
  return `$${name}@${identity}`
}

/** A Turn that starts with a skill must name each skill natively and in its text. */
function acceptTurn({ prompt, params }: FakeTurn): void {
  writeFileSync(join(home, 'last-turn-input.json'), JSON.stringify(params.input))
  const slowStart = /^SLOW_START (\d+)/.exec(prompt)
  // Blocking keeps the client waiting for the answer to its request.
  if (slowStart) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(slowStart[1]))
  const firstLine = prompt.split('\n', 1)[0]
  if (prompt === 'FAIL_START' || prompt.endsWith('THEN_FAIL') || firstLine.endsWith('THEN_FAIL'))
    throw new FakeRefusal('Turn refused')
  if (!prompt.startsWith('$review')) return
  const names = prompt.includes('$docs') ? ['review', 'docs'] : ['review']
  const [review, ...others] = names.map(skillReference)
  const expected = [
    ...names.map((name) => ({ type: 'skill', name, path: skillPath(name) })),
    { type: 'text', text: [review, 'inspect this', ...others].join(' ') }
  ]
  if (JSON.stringify(params.input) !== JSON.stringify(expected))
    throw new FakeRefusal('wrong skill input')
}

function discoveries(evidence: IdeaEvidence, model?: string): object | string {
  const latest = latestUserMessage(evidence)
  if (evidence.title === 'Keep suggestions') {
    const fresh = evidence.messages.filter(
      (message) => !(message as { contextOnly?: boolean }).contextOnly
    )
    if (latest.text === 'Initial 20 suggestions') {
      return {
        title: 'Keep suggestions',
        objective: 'Retain suggestions across errors',
        findings: Array.from({ length: 20 }, (_, index) => ({
          text: `Suggestion ${index + 1}`,
          sources: [latest.source]
        })),
        questions: [],
        answers: []
      }
    }
    if (latest.text.startsWith('Follow-up')) {
      return 'invalid JSON'
    }
    if (model === 'text-model') {
      if (fresh.length === 8) {
        return {
          title: 'Keep suggestions',
          objective: 'Retain suggestions across errors',
          findings: [
            { text: 'Suggestion 1', sources: [latest.source] },
            { text: 'New from second model', sources: [latest.source] }
          ],
          questions: [],
          answers: []
        }
      }
      return {
        title: 'Keep suggestions',
        objective: 'Retain suggestions across errors',
        findings: [
          { text: 'Suggestion 1', sources: [latest.source] },
          { text: 'Full reanalysis result', sources: [latest.source] }
        ],
        questions: [],
        answers: []
      }
    }
  }
  const suggested = [{ text: 'Which format?', blocking: true, sources: [latest.source] }]
  if (evidence.title === 'Question controls')
    suggested.push({ text: 'Which theme?', blocking: false, sources: [latest.source] })
  const known = new Set(evidence.questions.map(({ text }) => text))
  const unanswered = evidence.questions.filter((question) => !question.answer)
  return {
    title: 'Action color discovery',
    objective: 'Use the agreed action color',
    findings: [{ text: `Decision: ${latest.text}`, sources: [latest.source] }],
    questions: suggested.filter(({ text }) => !known.has(text)),
    answers: latest.text.includes('JSON')
      ? unanswered.map(({ id }) => ({ questionId: id, answer: 'JSON', sources: [latest.source] }))
      : []
  }
}

function ideaReply(prompt: string, model?: string): string | null {
  const project = evidenceFor(promptTasks.projectDefaults, prompt)
  if (project)
    return latestUserMessage(project).text === 'FAIL_PROJECT'
      ? 'invalid JSON'
      : JSON.stringify(projectDefaults)
  const breakdown = evidenceFor(promptTasks.breakdown, prompt)
  if (breakdown)
    return JSON.stringify(
      draftBreakdown(breakdown, {
        title: 'Deliver action indicators',
        objective: breakdown.currentSpecification!.intendedBehavior,
        criterion: 'Indicators use the reviewed color'
      })
    )
  const discussion = evidenceFor(promptTasks.discoveries, prompt)
  if (discussion) {
    const result = discoveries(discussion, model)
    return typeof result === 'string' ? result : JSON.stringify(result)
  }
  const specification = evidenceFor(promptTasks.specification, prompt)
  if (!specification) return null
  return JSON.stringify(
    latestUserMessage(specification).text === 'FAIL_SPECIFICATION'
      ? { problem: 42 }
      : draftSpecification(specification)
  )
}

const codeBlockSource = `if (ready) {\n    start()\n\n\tlog('${'long '.repeat(80)}')\n}`

let workspace = ''
let reviewing = false
const running = new Map<string, { turn: FakeTurn; timers: NodeJS.Timeout[] }>()
const awaitingPermission = new Map<string, { turn: FakeTurn; step: string }>()

const waitingApprovals = new Map<string, () => void>()

function reviewChangesEvidence(
  prompt: string
): { review: Array<{ messages: Array<{ content: string }> }> } | null {
  if (!prompt.startsWith(promptTasks.reviewChanges)) return null
  const match = prompt.match(/full review context at (".*?")/)
  if (!match) return null
  return JSON.parse(readFileSync(JSON.parse(match[1]) as string, 'utf8'))
}

function reply(prompt: string, model?: string): string {
  if (prompt === 'WEB_CITATIONS') return citationAnswer
  // The fence stays open, as it does while a code block is still streaming.
  if (prompt === 'CODE_BLOCK MENU_WAIT')
    return `Run \`npm test\`:\n\n\`\`\`ts\n${codeBlockSource}\n`
  // A new session receives the retained records ahead of the request.
  const request = prompt.startsWith('This is a new session for an existing Conversation.')
    ? prompt.replace(/^[\s\S]*?\n\nCurrent request:\n/, '')
    : prompt
  if (request.startsWith('PLAN_RESPONSE:')) return request.slice('PLAN_RESPONSE:'.length)
  if (prompt.startsWith(promptTasks.commitMessage)) return 'Implement the scoped change'
  const generated = ideaReply(prompt, model)
  if (generated) return generated
  if (prompt.startsWith(promptTasks.reviewChanges))
    return 'Drafted from review findings: fix the timezone conversion.'
  if (prompt.startsWith('Generate concise pull-request summaries'))
    return JSON.stringify({ implementation: 'Adds the example.', review: 'No Review ran.' })
  if (!reviewing) return 'Retained response'
  const status = prompt.includes('No implementation changes remain') ? 'none' : 'required'
  return `Retained response\n\n<!-- cubit-review-changes: ${status} -->`
}

/** When the answer and the end of a Turn arrive, in milliseconds after it starts. */
function timing(prompt: string, model?: string): { answer: number; end: number } {
  if (prompt.startsWith(promptTasks.commitMessage) && existsSync(join(home, 'slow-commit-message')))
    return { answer: 2000, end: 2500 }
  if (prompt.includes('MENU_WAIT')) return { answer: 500, end: 60_000 }
  const reviewDraft = reviewChangesEvidence(prompt)
  if (
    reviewDraft?.review.some(({ messages }) =>
      messages.some((message) => message.content.includes('SLOW_CHANGE_DRAFT'))
    )
  )
    return { answer: 15_000, end: 60_000 }
  if (prompt.startsWith(promptTasks.implementation)) return { answer: 1000, end: 2000 }
  const discussion = evidenceFor(promptTasks.discoveries, prompt)
  if (
    discussion?.title === 'Keep suggestions' &&
    model !== 'text-model' &&
    latestUserMessage(discussion).text.includes('INTERRUPT_EXTRACT')
  )
    return { answer: 500, end: 60_000 }
  const slowDraft = evidenceFor(promptTasks.specification, prompt)?.title === 'Discussed color'
  return slowDraft ? { answer: 2500, end: 2700 } : { answer: 500, end: 700 }
}

function implement(turn: FakeTurn): NodeJS.Timeout {
  writeFileSync(join(workspace, `implemented-${turn.number}.txt`), 'done')
  return setTimeout(
    () =>
      turn.completeItem({
        type: 'commandExecution',
        id: `check-${turn.number}`,
        command: 'pnpm test',
        cwd: '.',
        status: 'completed',
        commandActions: [],
        aggregatedOutput: 'pass',
        exitCode: 0,
        durationMs: 1
      }),
    300
  )
}

/** The estimate inspects the repository in one Turn and answers in the next. */
function estimate(turn: FakeTurn): void {
  if (turn.params.outputSchema) turn.answer(JSON.stringify(difficultyProposal))
  else
    turn.completeItem({
      type: 'commandExecution',
      id: `list-${turn.number}`,
      command: 'git ls-files',
      cwd: workspace,
      status: 'completed',
      commandActions: [{ type: 'listFiles', command: 'git ls-files', path: '.' }],
      exitCode: 0
    })
  turn.finish()
}

function runTurn(turn: FakeTurn): void {
  const { prompt } = turn
  if (
    turn.params.responsesapiClientMetadata?.purpose === 'difficulty_estimate' &&
    existsSync(join(home, 'answer-estimates'))
  ) {
    estimate(turn)
    return
  }
  if (prompt.startsWith(promptTasks.commitMessage) && existsSync(join(home, 'slow-commit-message')))
    writeFileSync(join(home, 'commit-message-started'), '')
  if (prompt === 'STREAM_PROBE') {
    const timers = [
      setTimeout(() => turn.delta('**First**'), 100),
      setTimeout(() => turn.delta('\n\nSecond *paragraph*'), 250),
      setTimeout(() => {
        running.delete(turn.id)
        turn.finish()
      }, 2000)
    ]
    running.set(turn.id, { turn, timers })
    return
  }
  if (prompt === 'PERMISSION_COMMAND' || prompt === 'PERMISSION_COMMAND_DELAYED') {
    const timers = [
      setTimeout(
        () => {
          turn.notify('item/started', {
            item: {
              type: 'commandExecution',
              id: 'perm-cmd-1',
              command: 'pnpm test -- first-launch',
              cwd: workspace,
              status: 'inProgress',
              commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
            }
          })
          awaitingPermission.set('perm-cmd-1', { turn, step: 'first-command' })
          turn.ask('perm-cmd-1', 'item/commandExecution/requestApproval', {
            itemId: 'perm-cmd-1',
            cwd: workspace,
            reason: 'Run the unit tests',
            commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
          })
        },
        prompt === 'PERMISSION_COMMAND_DELAYED' ? 3000 : 100
      )
    ]
    running.set(turn.id, { turn, timers })
    return
  }
  if (prompt === 'PERMISSION_FILES') {
    const timers = [
      setTimeout(() => {
        turn.notify('item/started', {
          item: {
            type: 'fileChange',
            id: 'perm-files-1',
            status: 'inProgress',
            changes: [
              {
                path: 'src/first.ts',
                kind: { type: 'update' },
                diff: '@@ -1 +1 @@\n-export const first = 1\n+export const first = 2'
              },
              {
                path: 'src/second.ts',
                kind: { type: 'add' },
                diff: '+export const second = 2'
              }
            ]
          }
        })
        awaitingPermission.set('perm-files-1', { turn, step: 'files' })
        turn.ask('perm-files-1', 'item/fileChange/requestApproval', {
          itemId: 'perm-files-1',
          reason: 'Update both modules'
        })
      }, 100)
    ]
    running.set(turn.id, { turn, timers })
    return
  }
  if (prompt === 'PERMISSION_NO_DETAILS') {
    const timers = [
      setTimeout(() => {
        awaitingPermission.set('perm-empty-1', { turn, step: 'empty' })
        turn.ask('perm-empty-1', 'item/commandExecution/requestApproval', {
          itemId: 'missing-item',
          reason: 'Check system health'
        })
      }, 100)
    ]
    running.set(turn.id, { turn, timers })
    return
  }
  if (prompt === 'CHANGE_AND_WAIT') {
    writeFileSync(join(workspace, 'partial.txt'), 'partial')
    running.set(turn.id, { turn, timers: [setTimeout(() => turn.delta('Partial answer'), 100)] })
    return
  }
  if (prompt === 'PERMISSION_STREAM') {
    const approval = 'item/commandExecution/requestApproval'
    const timers = [
      setTimeout(() => turn.ask('permission', approval, { itemId: 'command', cwd: '.' }), 300),
      setTimeout(() => turn.delta('Opening line.\n\n'.repeat(80)), 300),
      setInterval(() => turn.delta('Another line.\n\n'), 100)
    ]
    running.set(turn.id, { turn, timers })
    return
  }
  if (
    prompt.startsWith('Retry the interrupted turn') &&
    turn.params.approvalPolicy === 'untrusted'
  ) {
    const requestId = `retry-permission-${turn.number}`
    const timers = [
      setTimeout(() => {
        waitingApprovals.set(requestId, () => {
          running.delete(turn.id)
          turn.delta('Retried with approval')
          turn.finish('completed')
        })
        turn.ask(requestId, 'item/commandExecution/requestApproval', {
          itemId: `retry-command-${turn.number}`,
          cwd: '.'
        })
      }, 150)
    ]
    running.set(turn.id, { turn, timers })
    return
  }
  const liveUsage = /^LIVE_USAGE (\d+)$/.exec(prompt)
  if (liveUsage) reportUsage(Number(liveUsage[1]))
  const { answer, end } = timing(prompt, turn.params.model)
  const text = reply(prompt, turn.params.model)
  const timers = [
    setTimeout(() => turn.delta(text), answer),
    setTimeout(() => {
      running.delete(turn.id)
      turn.finish(prompt === 'FAIL_TURN' ? 'failed' : 'completed')
    }, end)
  ]
  if (prompt === 'WEB_CITATIONS')
    timers.push(setTimeout(() => turn.completeItem(searchItem()), 100))
  if (prompt.startsWith(promptTasks.implementation)) timers.push(implement(turn))
  running.set(turn.id, { turn, timers })
}

const installedSkills = [
  { name: 'review', description: 'Review this change', folder: 'review', scope: 'repo' },
  { name: 'ask-matt', description: 'Ask Matt about this code', folder: 'ask-matt', scope: 'repo' },
  { name: 'docs', description: 'Write documentation', folder: 'docs', scope: 'repo' },
  {
    name: 'suite:template-with-a-long-skill-name',
    description: 'Requires a missing runtime capability',
    folder: 'blocked',
    scope: 'user'
  }
] as const

const models = [
  {
    model: 'fake-model',
    displayName: 'Fake Model',
    inputModalities: ['text', 'image'],
    supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }],
    defaultReasoningEffort: 'low'
  },
  {
    model: 'text-model',
    displayName: 'Text Only',
    inputModalities: ['text'],
    supportedReasoningEfforts: []
  },
  {
    model: 'deep-model',
    displayName: 'Deep Thinker Extended Context Preview',
    inputModalities: ['text', 'image'],
    supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'high' }],
    defaultReasoningEffort: 'medium'
  }
]

function rateLimits(): object {
  const now = Math.floor(Date.now() / 1000)
  return {
    primary: { usedPercent: 14, windowDurationMins: 300, resetsAt: now + 7200 },
    secondary: { usedPercent: 2, windowDurationMins: 10_080, resetsAt: now + 604_800 }
  }
}

const liveResetsAt = Math.floor(Date.now() / 1000) + 7200

/** Sends the 5-hour window alone, as Codex does while a Turn runs. */
function reportUsage(usedPercent: number): void {
  const primary = { usedPercent, windowDurationMins: 300, resetsAt: liveResetsAt }
  send({ method: 'account/rateLimits/updated', params: { rateLimits: { primary } } })
}

function openThread(params: { cwd: string; developerInstructions?: string }): void {
  workspace = params.cwd
  reviewing = params.developerInstructions?.includes(reviewConversationInstructions) ?? false
}

// Local model providers must stay unavailable, so the tests never reach a real one.
if (process.argv.some((argument) => argument.startsWith('model_providers.'))) process.exit(2)

serveFakeCodex({
  skills: () =>
    installedSkills.map(({ folder, ...skill }) => ({
      ...skill,
      path: skillPath(folder),
      enabled: true
    })),
  startThread: openThread,
  resumeThread: openThread,
  acceptTurn,
  runTurn,
  steerTurn({ expectedTurnId }) {
    const turn = running.get(expectedTurnId)?.turn
    if (!turn) throw new FakeRefusal('no active turn to steer', -32600)
    if (turn.prompt === 'MENU_WAIT NO_STEER')
      throw new FakeRefusal('cannot steer a review turn', -32600)
    setTimeout(() => turn.delta(' Steered response'), 100)
  },
  answered(id, result) {
    const finish = waitingApprovals.get(String(id))
    if (finish) {
      waitingApprovals.delete(String(id))
      finish()
      return
    }
    const waiting = awaitingPermission.get(String(id))
    if (!waiting) return
    awaitingPermission.delete(String(id))
    const { turn, step } = waiting
    const accepted = result.decision === 'accept'
    if (step === 'first-command') {
      turn.completeItem({
        type: 'commandExecution',
        id: 'perm-cmd-1',
        command: 'pnpm test -- first-launch',
        cwd: workspace,
        status: accepted ? 'completed' : 'declined',
        commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }],
        exitCode: accepted ? 0 : null
      })
      turn.notify('item/started', {
        item: {
          type: 'commandExecution',
          id: 'perm-cmd-2',
          command: 'pnpm test -- first-launch',
          cwd: workspace,
          status: 'inProgress',
          commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
        }
      })
      awaitingPermission.set('perm-cmd-2', { turn, step: 'second-command' })
      turn.ask('perm-cmd-2', 'item/commandExecution/requestApproval', {
        itemId: 'perm-cmd-2',
        cwd: workspace,
        reason: 'Re-run the unit tests',
        commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
      })
      return
    }
    if (step === 'second-command') {
      turn.completeItem({
        type: 'commandExecution',
        id: 'perm-cmd-2',
        command: 'pnpm test -- first-launch',
        cwd: workspace,
        status: accepted ? 'completed' : 'declined',
        commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }],
        exitCode: accepted ? 0 : null
      })
      running.delete(turn.id)
      turn.answer('Commands finished')
      turn.finish('completed')
      return
    }
    if (step === 'files') {
      running.delete(turn.id)
      turn.answer('Files updated')
      turn.finish('completed')
      return
    }
    if (step === 'empty') {
      running.delete(turn.id)
      turn.answer('Health check handled')
      turn.finish('completed')
    }
  },
  interruptTurn({ turnId }) {
    const interrupted = running.get(turnId)
    interrupted?.timers.forEach(clearTimeout)
    running.delete(turnId)
    // The answer to the interrupt request comes first.
    setImmediate(() => interrupted?.turn.finish('interrupted'))
  },
  methods: {
    'thread/read': () => ({
      thread: {
        turns: [
          { items: [searchItem(), { type: 'agentMessage', id: 'answer', text: citationAnswer }] }
        ]
      }
    }),
    'account/read': () => ({ account: { type: 'test' }, requiresOpenaiAuth: true }),
    'account/rateLimits/read': () => ({ rateLimits: rateLimits() }),
    'model/list': () => ({ data: models, nextCursor: null })
  }
})
