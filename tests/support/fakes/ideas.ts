import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promptTasks } from '../../../src/main/conversations/prompts/promptTasks.ts'
import { serveFakeCodex, type FakeThreadParams, type FakeTurn } from '../fakeCodex.ts'
import {
  draftBreakdown,
  draftSpecification,
  evidenceFor,
  latestUserMessage,
  projectDefaults,
  type IdeaEvidence
} from './ideaReplies.ts'

const installedMethod = join(process.cwd(), 'method', 'SKILL.md')
const threadDirectories = new Map<string, string>()
const waiting = new Map<string | number, FakeTurn>()
let started = 0
/** What an ordinary Turn answers with, so tests can check the thread it ran in. */
let threadContext = {}

function rememberThread(id: string, { cwd, developerInstructions }: FakeThreadParams): void {
  threadDirectories.set(id, cwd)
  threadContext = { cwd, instructions: developerInstructions }
}

function projectDefaultsReply(evidence: IdeaEvidence, prompt: string): string {
  if (!prompt.includes('noun phrase') || !prompt.includes('human chose a Project name'))
    throw new Error('Missing naming instructions')
  return JSON.stringify(
    evidence.title === 'Bad project defaults' ? { name: '', description: 123 } : projectDefaults
  )
}

function specificationReply(evidence: IdeaEvidence, turn: FakeTurn): string {
  const usesMethod = turn.params.input.some(
    (item) => item.type === 'skill' && item.path === installedMethod
  )
  if (existsSync(installedMethod) && !usesMethod)
    throw new Error('Missing selected specification method')
  if (evidence.title === 'Bad JSON') return 'invalid'
  const draft = draftSpecification(evidence)
  const [requirement] = draft.requirements
  if (evidence.title === 'Bad source')
    requirement.sources[0] = { ...requirement.sources[0], messageId: randomUUID() }
  if (evidence.title === 'Bad requirement') requirement.existingId = randomUUID()
  if (evidence.title === 'Bad criterion')
    requirement.acceptanceCriteria[0].existingId = randomUUID()
  if (evidence.title === 'Duplicate requirement' && requirement.existingId)
    draft.requirements.push(structuredClone(requirement))
  if (evidence.title === 'Duplicate criterion' && requirement.acceptanceCriteria[0].existingId)
    requirement.acceptanceCriteria.push(structuredClone(requirement.acceptanceCriteria[0]))
  if (evidence.title === 'Missing evidence') requirement.sources = []
  return JSON.stringify(draft)
}

function discoveriesReply(evidence: IdeaEvidence): string {
  const latest = latestUserMessage(evidence)
  const assistant = evidence.messages.find((message) => message.role === 'assistant')
  const answerSource = evidence.title === 'Agent answer' ? assistant!.source : latest.source
  return JSON.stringify({
    title: 'Extracted title',
    objective: 'Extracted objective',
    findings: [{ text: latest.text, sources: [latest.source] }],
    questions: [{ text: 'What should be verified?', blocking: true, sources: [latest.source] }],
    answers: evidence.questions
      .filter((question) => !question.answer)
      .map((question) => ({ questionId: question.id, answer: 'JSON', sources: [answerSource] }))
  })
}

/** Returns null when the Turn must stay running. */
function reply(turn: FakeTurn): string | null {
  const { prompt } = turn
  const project = evidenceFor(promptTasks.projectDefaults, prompt)
  if (project) return projectDefaultsReply(project, prompt)
  const specification = evidenceFor(promptTasks.specification, prompt)
  if (specification)
    return specification.title === 'Cancelled generation'
      ? null
      : specificationReply(specification, turn)
  const breakdown = evidenceFor(promptTasks.breakdown, prompt)
  if (breakdown)
    return JSON.stringify(
      draftBreakdown(breakdown, {
        title: 'Deliver action colors',
        objective: 'Implement accepted action colors',
        criterion: 'Actions use accepted colors',
        blocksItself: breakdown.title === 'Cyclic breakdown'
      })
    )
  const discoveries = evidenceFor(promptTasks.discoveries, prompt)
  return discoveries ? discoveriesReply(discoveries) : JSON.stringify({ ...threadContext, prompt })
}

serveFakeCodex({
  skills: (cwd) =>
    existsSync(installedMethod)
      ? [
          {
            name: 'spec-method',
            description: 'Draft specification',
            scope: 'repo',
            path: join(cwd, 'method', 'SKILL.md'),
            enabled: true
          }
        ]
      : [],
  startThread(params) {
    if (params.sandbox !== 'read-only' || params.approvalPolicy !== 'never')
      throw new Error('Unsafe thread')
    const id = `thread-${++started}`
    rememberThread(id, params)
    return id
  },
  resumeThread(params) {
    if (threadDirectories.get(params.threadId) !== params.cwd)
      throw new Error('Must replace directory-bound thread')
    rememberThread(params.threadId, params)
  },
  acceptTurn({ params }) {
    if (
      params.sandboxPolicy.type !== 'readOnly' ||
      params.sandboxPolicy.networkAccess ||
      params.approvalPolicy !== 'never'
    )
      throw new Error('Unsafe Turn')
  },
  runTurn(turn) {
    const answer = reply(turn)
    if (answer === null) return
    const requestId = `external-${turn.number}`
    waiting.set(requestId, turn)
    // Establish the streamed Turn so the request exercises a known-Turn denial.
    turn.delta(answer)
    if (turn.prompt === 'WRITE_ATTEMPT') {
      turn.ask(requestId, 'item/commandExecution/requestApproval', {
        itemId: 'write',
        command: 'touch notes.md',
        commandActions: []
      })
      return
    }
    turn.ask(requestId, 'item/tool/requestUserInput', { itemId: 'external', questions: [] })
  },
  answered(id, result) {
    if (waiting.get(id)?.prompt === 'WRITE_ATTEMPT' && result.decision !== 'decline')
      throw new Error('Allowed a write')
    waiting.get(id)?.finish()
    waiting.delete(id)
  }
})
