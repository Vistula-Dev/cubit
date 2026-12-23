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

function completeCommand(command: string): void {
  inspection.completeItem({
    id: command,
    type: 'commandExecution',
    command,
    cwd: process.cwd(),
    status: 'completed',
    commandActions: [{ type: 'unknown', command }]
  })
}

function isEstimateThread(params: FakeThreadParams): boolean {
  const config = params.config as {
    project_doc_max_bytes: number
    model_providers?: { cubit_ollama?: { base_url: string; wire_api: string } }
  }
  const provider = config.model_providers?.cubit_ollama
  return (
    params.cwd === process.cwd() &&
    params.sandbox === 'read-only' &&
    params.approvalPolicy === 'on-request' &&
    params.ephemeral === true &&
    params.model === 'local-model' &&
    params.modelProvider === 'cubit_ollama' &&
    params.personality === 'none' &&
    params.threadSource === 'cubit-difficulty-estimate' &&
    params.baseInstructions === undefined &&
    params.developerInstructions.includes('The task has two turns') &&
    config.project_doc_max_bytes === 0 &&
    provider?.base_url === 'http://127.0.0.1:41234/v1' &&
    provider.wire_api === 'responses'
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
    emptyRepository = turn.prompt.includes('Empty repository')
    if (turn.prompt.includes('Skip repository tools')) {
      turn.answer('Inspection complete.')
      return turn.finish()
    }
    requestCommand(
      firstCommands.find(({ name }) => turn.prompt.includes(name))?.command ?? listFiles
    )
  },
  answered(id, result) {
    if (result.decision !== 'accept') return inspection.finish('failed')
    if (id !== readFile) {
      completeCommand(listFiles)
      return emptyRepository ? inspection.finish() : requestCommand(readFile)
    }
    completeCommand(readFile)
    inspection.answer('Inspected the relevant provider code.')
    inspection.finish()
  }
})
