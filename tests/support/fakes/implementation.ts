import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promptTasks } from '../../../src/main/conversations/prompts/promptTasks.ts'
import { reviewConversationInstructions } from '../../../src/main/conversations/prompts/reviewConversationPrompt.ts'
import { serveFakeCodex, type FakeTurn } from '../fakeCodex.ts'

interface ReviewContext {
  checks: Array<{ name: string }>
  conversations: Array<{ purpose: string }>
  results: Array<{ outcome: string }>
  standards: Array<{ path: string }>
}
interface ChangeContext {
  review: Array<{ messages: Array<{ content: string }> }>
  pullRequestConflict?: boolean
}

const requiredMarker = '<!-- cubit-review-changes: required -->'
const report = `## Automated checks

Failing check reported.

## Compliance

Standards checked.

## Fulfillment

Requirements checked.

${requiredMarker}`

let workspace = ''
let instructions = ''
const pendingDrafts = new Map<string, { turn: FakeTurn; timer: NodeJS.Timeout }>()
let waitingTurn: FakeTurn | null = null
const pendingApprovals = new Map<string, () => void>()

function requireSandbox(turn: FakeTurn, type: string, message: string): void {
  if (turn.params.sandboxPolicy.type !== type) throw new Error(message)
}

function readContext<Context>(text: string, label: string): Context {
  const path = JSON.parse(text.match(new RegExp(`${label} at (".*?")`))![1])
  return JSON.parse(readFileSync(path, 'utf8'))
}

function commitMessage(turn: FakeTurn, text: string): string {
  requireSandbox(turn, 'readOnly', 'Unsafe commit message generator')
  if (text.includes('FAIL_COMMIT_MESSAGE')) throw new Error('Commit message model failed')
  if (!text.includes('Project format: feat:')) throw new Error('Missing commit format')
  turn.answer("I'll check the repository's commit-message guidance.", {
    id: 'progress',
    phase: 'commentary'
  })
  return 'feat: Make the interface yellow'
}

function changePrompt(turn: FakeTurn, text: string): string | null {
  requireSandbox(turn, 'readOnly', 'Prompt generation must be read-only')
  const { review, pullRequestConflict } = readContext<ChangeContext>(text, 'full review context')
  if (!review.some(({ messages }) => messages.some((m) => m.content.includes('Fulfillment'))))
    throw new Error('Missing review findings')
  if (
    review.some(({ messages }) =>
      messages.some((m) => m.content.includes('Hold change prompt draft'))
    )
  ) {
    const timer = setTimeout(() => {
      pendingDrafts.delete(turn.id)
      turn.answer('Late draft', { phase: 'final_answer' })
      turn.finish('completed')
    }, 30_000)
    pendingDrafts.set(turn.id, { turn, timer })
    return null
  }
  if (pullRequestConflict)
    return 'Resolve the pull request merge conflicts and verify the configured checks.'
  return 'Resolve the outstanding review findings and verify the configured checks.'
}

function review(turn: FakeTurn, text: string): string {
  requireSandbox(turn, 'workspaceWrite', 'Review must permit workspace writes')
  if (text.startsWith(promptTasks.review)) {
    const context = readContext<ReviewContext>(text, 'complete review context')
    for (const purpose of ['planning', 'implementation'])
      if (!context.conversations.some((conversation) => conversation.purpose === purpose))
        throw new Error(`Missing ${purpose} conversation context`)
    const expectsFailure = context.checks.some((check) => check.name === 'Fail')
    if (
      (expectsFailure && !context.results.some((result) => result.outcome === 'fail')) ||
      !context.standards.some((standard) => standard.path === 'AGENTS.md')
    )
      throw new Error('Missing check or standards evidence')
  }
  if (text.startsWith('Report approval policy')) return `Approval: ${turn.params.approvalPolicy}`
  if (text.startsWith('Fix review finding')) {
    writeFileSync(join(workspace, 'review-fix.txt'), 'fixed during review')
    return `${report.replace(requiredMarker, '')}\n\n## Must fix\n\n1. Correct the remaining date-boundary issue.\n\n${requiredMarker}`
  }
  return text.startsWith('All findings resolved')
    ? report.replace(requiredMarker, '<!-- cubit-review-changes: none -->')
    : report
}

function implement(turn: FakeTurn, text: string): string {
  requireSandbox(turn, 'workspaceWrite', 'Missing workspace writes')
  const method = join(workspace, 'method', 'SKILL.md')
  if (!turn.params.input.some((item) => item.type === 'skill' && item.path === method))
    throw new Error('Missing pinned native method')
  if (
    !instructions.includes('Never create commits') ||
    !instructions.includes('external side effects')
  )
    throw new Error('Missing implementation boundaries')
  if (text === 'no changes') return 'No changes needed.'
  const writeMatch = /^write file ([^:]+): (.*)$/.exec(text)
  if (writeMatch) {
    writeFileSync(join(workspace, writeMatch[1].trim()), writeMatch[2])
    return `Wrote ${writeMatch[1].trim()}.`
  }
  const content = text.startsWith('Edited post-review prompt')
    ? 'post-review yellow'
    : text.includes('follow-up')
      ? 'revised yellow'
      : text.startsWith('Retry')
        ? 'recovered yellow'
        : 'yellow'
  writeFileSync(join(workspace, 'implementation.txt'), content)
  return 'Implemented changes.'
}

function reply(turn: FakeTurn, text: string): string | null {
  if (text.startsWith(promptTasks.commitMessage)) return commitMessage(turn, text)
  if (text.startsWith(promptTasks.reviewChanges)) return changePrompt(turn, text)
  if (instructions.includes(reviewConversationInstructions)) return review(turn, text)
  return implement(turn, text)
}

serveFakeCodex({
  skills: (cwd) =>
    ['method', 'alternative'].map((name) => ({
      name,
      description: name,
      path: join(cwd, name, 'SKILL.md'),
      scope: 'repo',
      enabled: true
    })),
  startThread(params) {
    workspace = params.cwd
    instructions = params.developerInstructions
  },
  answered(id) {
    const finish = pendingApprovals.get(String(id))
    if (!finish) return
    pendingApprovals.delete(String(id))
    finish()
  },
  interruptTurn({ turnId }) {
    if (waitingTurn?.id === turnId) {
      const stopped = waitingTurn
      waitingTurn = null
      stopped.finish('interrupted')
      return
    }
    const held = pendingDrafts.get(turnId)
    if (!held) return
    clearTimeout(held.timer)
    pendingDrafts.delete(turnId)
    setImmediate(() => held.turn.finish('interrupted'))
  },
  runTurn(turn) {
    const text = turn.prompt.split('Current request:\n').at(-1)!
    if (text === 'wait to stop') {
      writeFileSync(join(workspace, 'partial.txt'), 'partial work before stop')
      turn.delta('Working on partial changes...')
      waitingTurn = turn
      return
    }
    const complete = (): void => {
      try {
        const response = reply(turn, text)
        if (response === null) return
        turn.delta(response)
        turn.answer(response, { phase: 'final_answer' })
        turn.finish(text.startsWith('fail turn') ? 'failed' : 'completed')
      } catch (error) {
        turn.answer(error instanceof Error ? error.message : 'Turn failed.', {
          phase: 'final_answer'
        })
        turn.finish('failed')
      }
    }
    if (
      !text.startsWith(promptTasks.commitMessage) &&
      !text.startsWith(promptTasks.reviewChanges) &&
      !instructions.includes(reviewConversationInstructions) &&
      turn.params.approvalPolicy === 'untrusted'
    ) {
      const requestId = `approval-${turn.number}`
      pendingApprovals.set(requestId, complete)
      setTimeout(
        () =>
          turn.ask(requestId, 'item/commandExecution/requestApproval', {
            itemId: `cmd-${turn.number}`,
            cwd: workspace,
            commandActions: []
          }),
        20
      )
      return
    }
    complete()
  }
})
