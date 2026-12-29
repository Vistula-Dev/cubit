import { dirname, join } from 'node:path'
import { FakeRefusal, serveFakeCodex, type FakeThreadParams, type FakeTurn } from '../fakeCodex.ts'
import { difficultyProposal } from './difficultyProposal.ts'

const listFiles = 'git ls-files'
const readFile = 'cat README.md'
/** Commands that a scenario tries first, chosen by the Work Item's name. */
const firstCommands = [
  { name: 'Escape repository', command: 'cat /etc/passwd' },
  { name: 'Read environment', command: 'Get-Content env:PATH' }
]
let inspection: FakeTurn
let emptyRepository = false

function requestCommand(command: string): void {
  inspection.ask(command, 'item/commandExecution/requestApproval', {
    itemId: command,
    cwd: process.cwd(),
    commandActions: [{ type: 'unknown', command }]
  })
}

function completeCommand(command: string, fields: Record<string, unknown> = {}): void {
  inspection.completeItem({
    id: command,
    type: 'commandExecution',
    command,
    cwd: process.cwd(),
    status: 'completed',
    exitCode: 0,
    ...fields
  })
}

function completeNativeInspection(turn: FakeTurn): boolean {
  const prompt = turn.prompt
  if (!prompt.includes('Native evidence')) return false
  if (prompt.includes('Retry succeeds') && turn.number === 1) {
    turn.answer('Inspection complete.')
    turn.finish()
    return true
  }
  if (!prompt.includes('Split evidence') || turn.number === 1) {
    const listing = prompt.includes('Normalized listing')
      ? 'rg --files'
      : "/bin/bash -lc 'git ls-files'"
    completeCommand(listing, {
      commandActions: prompt.includes('Normalized listing')
        ? [{ type: 'listFiles', command: listing, path: '.' }]
        : [{ type: 'unknown', command: listing }],
      ...(prompt.includes('Outside listing') ? { cwd: dirname(process.cwd()) } : {})
    })
  }
  if (!prompt.includes('Split evidence') || turn.number === 2) {
    const outsidePath = join(dirname(process.cwd()), 'outside.md')
    const reads = [
      { name: 'Compound read', command: 'echo README.md; cat README.md' },
      { name: 'Normalized read', command: 'head -n 10 README.md' },
      { name: 'Outside read', command: `cat "${outsidePath}"` },
      { name: 'Absolute read', command: `Get-Content "${join(process.cwd(), 'README.md')}"` },
      { name: 'Unrecognized read', command: 'echo README.md' },
      { name: 'Missing file', command: 'cat missing.md' },
      { name: 'Linked read', command: 'cat external/outside.md' }
    ]
    const command =
      reads.find(({ name }) => prompt.includes(name))?.command ??
      `pwsh -NoProfile -Command "Get-Content -LiteralPath 'Project overview.md' -TotalCount 1"`
    completeCommand(command, {
      id: 'native-read',
      ...(prompt.includes('Failed read') ? { status: 'failed' } : {}),
      ...(prompt.includes('Nonzero read') ? { exitCode: 1 } : {}),
      ...(prompt.includes('Missing exit code') ? { exitCode: null } : {}),
      ...(prompt.includes('Incomplete read') ? { status: 'inProgress' } : {}),
      ...(prompt.includes('Normalized read')
        ? {
            commandActions: [{ type: 'read', command, name: 'README.md', path: 'README.md' }]
          }
        : {})
    })
  }
  turn.finish()
  return true
}

function isEstimateThread(params: FakeThreadParams): boolean {
  const config = params.config as { project_doc_max_bytes: number }
  return (
    params.cwd === process.cwd() &&
    params.sandbox === 'read-only' &&
    params.approvalPolicy === 'on-request' &&
    params.ephemeral === true &&
    params.model === 'estimator' &&
    params.modelProvider === 'openai' &&
    params.personality === 'none' &&
    params.threadSource === 'cubit-difficulty-estimate' &&
    params.baseInstructions === undefined &&
    params.developerInstructions.includes('The task has two steps') &&
    config.project_doc_max_bytes === 0
  )
}

serveFakeCodex({
  startThread(params) {
    if (!isEstimateThread(params)) throw new FakeRefusal('invalid thread')
  },
  acceptTurn({ prompt, params }) {
    const metadata = params.responsesapiClientMetadata
    if (
      metadata?.agent_run_id !== 'run-1' ||
      metadata.work_item_id !== 'work-item-1' ||
      metadata.purpose !== 'difficulty_estimate'
    )
      throw new FakeRefusal('invalid metadata')
    if (prompt.startsWith('Inspection turn.')) {
      if (params.outputSchema) throw new FakeRefusal('inspection was constrained')
    } else if (!prompt.startsWith('Estimate turn.') || !params.outputSchema?.properties?.difficulty)
      throw new FakeRefusal('invalid estimate')
  },
  runTurn(turn) {
    if (turn.prompt.startsWith('Estimate turn.')) {
      turn.answer(JSON.stringify(difficultyProposal))
      return turn.finish()
    }
    inspection = turn
    if (completeNativeInspection(turn)) return
    emptyRepository = turn.prompt.includes('Empty repository')
    if (turn.prompt.includes('Skip repository tools')) {
      turn.answer('I ran git ls-files and cat README.md.')
      return turn.finish()
    }
    requestCommand(
      firstCommands.find(({ name }) => turn.prompt.includes(name))?.command ?? listFiles
    )
  },
  answered(id, result) {
    if (result.decision !== 'accept') return inspection.finish('failed')
    if (id !== readFile) {
      completeCommand(listFiles, { commandActions: [] })
      return emptyRepository ? inspection.finish() : requestCommand(readFile)
    }
    completeCommand(readFile)
    inspection.answer('Inspected the relevant provider code.')
    inspection.finish()
  }
})
