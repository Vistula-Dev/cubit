import { UserFacingError } from '../UserFacingError.ts'
import { isAbsolute, resolve } from 'node:path'
import { providerNames, type ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import { git } from '../repository/git.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import { codexRepositoryEvidence } from './codex/repositoryEvidence.ts'
import {
  readOnlyRunMessageSchema,
  type ReadOnlyCommandExecution,
  type RuntimeCommandExecution
} from './runtimeMessages.ts'

export interface ReadOnlyRunInput {
  cwd: string
  developerInstructions: string
  effort?: string
  inspectionPrompt: string
  model: string
  outputSchema?: object
  provider: ProviderId
  resultPrompt: string
  runId: string
  workItemId: string
}

interface ActiveTurn {
  assistantText: string
  commands: ReadOnlyCommandExecution[]
  failure?: string
  finish: (error?: Error) => void
  id?: string
}

/** What the one kind of read-only run produces, as named in messages. */
const artifact = 'difficulty estimate'
const timeoutMs = 180_000
/** Whether a command only prints files of the repository, judged by its text alone. */
function isReadOnlyRepositoryCommand(command: string): boolean {
  const trimmed = command.trim()
  return (
    trimmed === 'git ls-files' ||
    (/^(?:Get-Content|cat|rg)(?:\s|$)/i.test(trimmed) &&
      !/[;&|><`$:\r\n]/.test(trimmed) &&
      !/(?:^|\s)(?:\\\\|\/|~[\\/]|\.\.[\\/])/.test(trimmed))
  )
}

function listsFilesOnly(command: string): boolean {
  return /(?:^|\s)--files(?:\s|$)/i.test(command)
}

/** Whether a read-only command shows file content rather than file names. */
function isRepositoryInspectionCommand(command: string): boolean {
  return (
    isReadOnlyRepositoryCommand(command) &&
    command.trim() !== 'git ls-files' &&
    !(/^rg\s/i.test(command.trim()) && listsFilesOnly(command))
  )
}

/** Whether every action of a requested command reads inside the repository. */
function readsRepositoryOnly(
  repository: string,
  {
    cwd,
    commandActions
  }: { cwd?: string | null; commandActions?: RuntimeCommandExecution['commandActions'] | null }
): boolean {
  const directory = resolve(cwd ?? repository)
  return (
    isInsideWorkspace(repository, directory) &&
    !!commandActions?.length &&
    commandActions.every((action) =>
      action.type === 'unknown'
        ? isReadOnlyRepositoryCommand(action.command)
        : !action.path || isInsideWorkspace(repository, resolve(directory, action.path))
    )
  )
}

function showsRepositoryContent(
  repository: string,
  { commandActions, cwd }: ReadOnlyCommandExecution
): boolean {
  return !!commandActions?.some((action) => {
    switch (action.type) {
      case 'read': {
        const path = resolve(cwd, action.path)
        return path !== repository && isInsideWorkspace(repository, path)
      }
      case 'search':
        return (
          isInsideWorkspace(repository, resolve(cwd, action.path ?? '.')) &&
          !listsFilesOnly(action.command)
        )
      case 'unknown':
        return isInsideWorkspace(repository, cwd) && isRepositoryInspectionCommand(action.command)
      default:
        return false
    }
  })
}

/** Identifies the evidence still needed to proceed with an estimate. */
async function missingRepositoryEvidence(
  toolCalls: ReadOnlyCommandExecution[],
  cwd: string,
  provider: ProviderId
): Promise<string | undefined> {
  const repository = resolve(cwd)
  const completed = toolCalls.filter(({ status }) => status === 'completed')
  const codexEvidence =
    provider === 'codex'
      ? completed.map((command) => codexRepositoryEvidence(repository, command))
      : undefined
  const normalized =
    provider === 'codex'
      ? completed
          .filter(
            ({ cwd, exitCode }) =>
              exitCode === 0 && isAbsolute(cwd) && isInsideWorkspace(repository, cwd)
          )
          .map(({ commandActions, ...command }) => ({
            ...command,
            commandActions: commandActions?.filter(
              (action) =>
                action.type !== 'unknown' &&
                (!action.path || isInsideWorkspace(repository, resolve(command.cwd, action.path)))
            )
          }))
      : completed
  const listed =
    codexEvidence?.includes('listing') ||
    normalized.some(({ commandActions }) =>
      commandActions?.some(
        (action) =>
          action.type === 'listFiles' ||
          (action.type === 'unknown' && action.command.trim() === 'git ls-files')
      )
    )
  if (!listed) return 'list repository files'
  if (
    codexEvidence?.includes('reading') ||
    normalized.some((toolCall) => showsRepositoryContent(repository, toolCall))
  )
    return
  // A repository without tracked files has nothing to read, so listing it is enough evidence.
  const hasTrackedFiles = await git(cwd, ['ls-files']).then(
    (output) => output.trim() !== '',
    () => true
  )
  return hasTrackedFiles ? 'inspect relevant repository files' : undefined
}

async function startReadOnlyThread(
  process: AgentRuntimeProcess,
  input: ReadOnlyRunInput,
  agent: string,
  signal: AbortSignal
): Promise<string> {
  const modelProvider = input.provider === 'claude' ? 'anthropic' : 'openai'
  const thread = await process.openThread(
    {
      approvalPolicy: 'on-request',
      cwd: input.cwd,
      developerInstructions: input.developerInstructions,
      model: input.model,
      modelProvider,
      sandbox: 'read-only',
      temporary: {
        source: 'cubit-difficulty-estimate',
        config: { project_doc_max_bytes: 0 }
      }
    },
    signal
  )
  const matches = (actual: string | null | undefined, expected: string): boolean =>
    actual === undefined || actual === expected
  if (
    !matches(thread.cwd, input.cwd) ||
    !matches(thread.model, input.model) ||
    !matches(thread.modelProvider, modelProvider)
  )
    throw new UserFacingError(`${agent} started the ${artifact} with unexpected metadata.`)
  return thread.id
}

/** Lets an agent inspect a repository without changing it and returns its answer as text. */
export async function runReadOnly(
  process: AgentRuntimeProcess,
  input: ReadOnlyRunInput,
  signal: AbortSignal
): Promise<string> {
  const agent = providerNames[input.provider]
  const threadId = await startReadOnlyThread(process, input, agent, signal)
  let active: ActiveTurn | undefined
  let terminalError: Error | undefined
  const unsubscribe = process.onMessage((value) => {
    const parsed = readOnlyRunMessageSchema.safeParse(value)
    if (!parsed.success || parsed.data.params.threadId !== threadId) return false
    const message = parsed.data
    const turnId =
      message.method === 'turn/completed' ? message.params.turn.id : message.params.turnId
    if (!active || (active.id && turnId !== active.id)) return false
    active.id = turnId
    switch (message.method) {
      case 'error':
        if (!message.params.willRetry) active.failure = message.params.error.message
        break
      case 'turn/completed':
        active.finish(
          message.params.turn.status === 'completed'
            ? undefined
            : turnFailure(agent, message.params.turn.error?.message ?? active.failure, 'complete')
        )
        break
      case 'item/completed':
        if (message.params.item.type === 'commandExecution')
          active.commands.push(message.params.item)
        else active.assistantText = message.params.item.text
        break
      case 'item/commandExecution/requestApproval':
        if (readsRepositoryOnly(resolve(input.cwd), message.params)) process.approve(message.id)
        else process.decline(message.id)
        break
      default:
        process.decline(message.id)
    }
    return true
  })

  const interrupt = (error: Error): void => {
    terminalError = error
    active?.finish(error)
    if (active?.id) void process.interruptTurn(threadId, active.id).catch(() => undefined)
  }
  const cancel = (): void =>
    interrupt(new UserFacingError(`${agent} ${artifact} generation was cancelled.`))
  const timer = setTimeout(
    () => interrupt(new UserFacingError(`${agent} ${artifact} generation timed out.`)),
    timeoutMs
  )
  signal.addEventListener('abort', cancel, { once: true })

  const runTurn = async (text: string, outputSchema?: object): Promise<ActiveTurn> => {
    if (terminalError) throw terminalError
    let finish!: ActiveTurn['finish']
    const completed = new Promise<void>((resolve, reject) => {
      finish = (error) => (error ? reject(error) : resolve())
    })
    void completed.catch(() => undefined)
    const current: ActiveTurn = { assistantText: '', commands: [], finish }
    active = current
    try {
      const started = await process.startTurn(
        {
          threadId,
          cwd: input.cwd,
          input: [{ type: 'text', text }],
          metadata: {
            agent_run_id: input.runId,
            purpose: 'difficulty_estimate',
            work_item_id: input.workItemId
          },
          ...(input.effort ? { effort: input.effort } : {}),
          ...(outputSchema ? { outputSchema } : {})
        },
        signal
      )
      if (current.id && current.id !== started.id)
        throw new UserFacingError(`${agent} returned mismatched ${artifact} Turn events.`)
      current.id = started.id
      if (started.status !== 'inProgress')
        current.finish(
          started.status === 'completed'
            ? undefined
            : turnFailure(agent, started.error?.message, 'start')
        )
      await completed
      return current
    } finally {
      if (active === current) active = undefined
    }
  }

  try {
    const inspect = async (prompt: string): Promise<string | undefined> => {
      const { commands } = await runTurn(prompt)
      return missingRepositoryEvidence(commands, input.cwd, input.provider)
    }
    let missing = await inspect(input.inspectionPrompt)
    if (missing && input.provider === 'codex')
      missing = await inspect(
        `${input.inspectionPrompt}\n\nCubit could not verify the previous inspection. Run git ls-files in the repository root as its own command. If there are tracked files, read one relevant file in a separate command using cat or Get-Content with a single literal file path.`
      )
    if (missing) throw new UserFacingError(`${agent} did not ${missing} before ${artifact}.`)
    const result = await runTurn(input.resultPrompt, input.outputSchema)
    return result.assistantText
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    unsubscribe()
    void process.closeThread(threadId).catch(() => undefined)
  }
}

function turnFailure(agent: string, detail: string | undefined, phase: string): Error {
  const message = detail?.replace(/\s+/g, ' ').trim().slice(0, 220)
  return new UserFacingError(
    message
      ? `${agent} could not ${phase} the ${artifact}: ${message}`
      : `${agent} did not ${phase} the ${artifact} Turn.`
  )
}
