import { UserFacingError } from '../UserFacingError.ts'
import { resolve } from 'node:path'
import { z } from 'zod'
import { isHostedProvider, providerNames, type ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import { git } from '../repository/git.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import {
  readOnlyRunMessageSchema,
  emptyResultSchema,
  threadStartSchema,
  turnStartSchema,
  type RuntimeCommandExecution
} from './runtimeMessages.ts'

/** A runtime for one read-only run; `port` is set when a local server hosts its model. */
export interface ReadOnlyConnection {
  process: AgentRuntimeProcess
  port?: number
  close: () => Promise<void>
}

export interface ReadOnlyRunInput {
  artifactLabel: string
  cwd: string
  developerInstructions: string
  effort?: string
  inspectionPrompt: string
  model: string
  outputSchema?: object
  port?: number
  provider: ProviderId
  purpose: 'difficulty_estimate'
  resultPrompt: string
  runId: string
  threadSource: string
  workItemId: string
}

export interface ReadOnlyRunResult {
  assistantText: string
  toolCalls: RuntimeCommandExecution[]
}

interface ActiveTurn {
  assistantText: string
  completed: Promise<void>
  failure?: string
  finish: (error?: Error) => void
  id?: string
}

const timeoutMs = 180_000
const readOnlyThreadStartSchema = threadStartSchema.extend({
  thread: z.object({
    id: z.string().min(1).max(200),
    cwd: z.string().max(4096).optional(),
    model: z.string().min(1).max(200).optional(),
    modelProvider: z.string().min(1).max(200).optional()
  })
})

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
  { commandActions, cwd }: RuntimeCommandExecution
): boolean {
  return commandActions.some((action) => {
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

/** Refuses a result that is not based on the files of the repository. */
async function assertRepositoryInspected(
  toolCalls: RuntimeCommandExecution[],
  cwd: string,
  agent: string,
  artifactLabel: string
): Promise<void> {
  const completed = toolCalls.filter(({ status }) => status === 'completed')
  const listed = completed.some(({ commandActions }) =>
    commandActions.some(
      (action) =>
        action.type === 'listFiles' ||
        (action.type === 'unknown' && action.command.trim() === 'git ls-files')
    )
  )
  if (!listed)
    throw new UserFacingError(`${agent} did not list repository files before ${artifactLabel}.`)
  if (completed.some((toolCall) => showsRepositoryContent(resolve(cwd), toolCall))) return
  // A repository without tracked files has nothing to read, so listing it is enough evidence.
  const hasTrackedFiles = await git(cwd, ['ls-files']).then(
    (output) => output.trim() !== '',
    () => true
  )
  if (hasTrackedFiles)
    throw new UserFacingError(
      `${agent} did not inspect relevant repository files before ${artifactLabel}.`
    )
}

async function startReadOnlyThread(
  process: AgentRuntimeProcess,
  input: ReadOnlyRunInput,
  local: boolean,
  agent: string,
  signal: AbortSignal
): Promise<string> {
  if (local && input.port === undefined) throw new UserFacingError('Local model port is required.')
  const modelProvider = local
    ? `cubit_${input.provider}`
    : input.provider === 'claude'
      ? 'anthropic'
      : 'openai'
  const { thread } = await process.request(
    'thread/start',
    {
      approvalPolicy: 'on-request',
      config: {
        ...(local
          ? {
              model_providers: {
                [modelProvider]: {
                  name: providerNames[input.provider],
                  base_url: `http://127.0.0.1:${input.port}/v1`,
                  wire_api: 'responses'
                }
              }
            }
          : {}),
        project_doc_max_bytes: 0
      },
      cwd: input.cwd,
      developerInstructions: input.developerInstructions,
      ephemeral: true,
      model: input.model,
      modelProvider,
      personality: 'none',
      sandbox: 'read-only',
      serviceName: 'cubit',
      threadSource: input.threadSource
    },
    readOnlyThreadStartSchema,
    15_000,
    signal
  )
  const matches = (actual: string | undefined, expected: string): boolean =>
    actual === expected || (actual === undefined && !local)
  if (
    !matches(thread.cwd, input.cwd) ||
    !matches(thread.model, input.model) ||
    !matches(thread.modelProvider, modelProvider)
  )
    throw new UserFacingError(
      `${agent} started the ${input.artifactLabel} with unexpected metadata.`
    )
  return thread.id
}

/** Lets an agent inspect a repository without changing it and then asks it for one result. */
export async function runReadOnly(
  process: AgentRuntimeProcess,
  input: ReadOnlyRunInput,
  signal: AbortSignal,
  onToolCall: (toolCall: RuntimeCommandExecution) => void = () => {}
): Promise<ReadOnlyRunResult> {
  // Local models run through Codex, so its name is the one to report for them.
  const local = !isHostedProvider(input.provider)
  const agent = providerNames[local ? 'codex' : input.provider]
  const threadId = await startReadOnlyThread(process, input, local, agent, signal)
  const toolCalls: RuntimeCommandExecution[] = []
  let active: ActiveTurn | undefined
  let terminalError: Error | undefined
  const unsubscribe = process.onMessage((value) => {
    const parsed = readOnlyRunMessageSchema.safeParse(value)
    if (!parsed.success || parsed.data.params.threadId !== threadId) return false
    const message = parsed.data
    if (message.method === 'error') {
      if (!active || (active.id && message.params.turnId !== active.id)) return false
      active.id = message.params.turnId
      if (!message.params.willRetry) active.failure = message.params.error.message
      return true
    }
    if (message.method === 'turn/completed') {
      if (!active || (active.id && message.params.turn.id !== active.id)) return false
      active.id = message.params.turn.id
      active.finish(
        message.params.turn.status === 'completed'
          ? undefined
          : turnFailure(
              agent,
              input.artifactLabel,
              message.params.turn.error?.message ?? active.failure,
              'complete'
            )
      )
      return true
    }
    if (!active || (active.id && message.params.turnId !== active.id)) return false
    active.id = message.params.turnId
    if (message.method === 'item/completed') {
      if (message.params.item.type === 'commandExecution') {
        toolCalls.push(message.params.item)
        onToolCall(message.params.item)
      } else active.assistantText = message.params.item.text
      return true
    }
    if (message.method === 'item/commandExecution/requestApproval') {
      if (readsRepositoryOnly(resolve(input.cwd), message.params)) process.approve(message.id)
      else process.decline(message.id)
    } else process.decline(message.id)
    return true
  })

  const interrupt = (error: Error): void => {
    terminalError = error
    active?.finish(error)
    if (active?.id)
      void process
        .request('turn/interrupt', { threadId, turnId: active.id }, emptyResultSchema, 5_000)
        .catch(() => undefined)
  }
  const cancel = (): void =>
    interrupt(new UserFacingError(`${agent} ${input.artifactLabel} generation was cancelled.`))
  const timer = setTimeout(
    () => interrupt(new UserFacingError(`${agent} ${input.artifactLabel} generation timed out.`)),
    timeoutMs
  )
  signal.addEventListener('abort', cancel, { once: true })

  const runTurn = async (text: string, outputSchema?: object): Promise<string> => {
    if (terminalError) throw terminalError
    let settled = false
    let settle!: (error?: Error) => void
    const completed = new Promise<void>((resolve, reject) => {
      settle = (error) => (error ? reject(error) : resolve())
    })
    void completed.catch(() => undefined)
    const current: ActiveTurn = {
      assistantText: '',
      completed,
      finish: (error) => {
        if (settled) return
        settled = true
        settle(error)
      }
    }
    active = current
    try {
      const started = await process.request(
        'turn/start',
        {
          threadId,
          input: [{ type: 'text', text }],
          responsesapiClientMetadata: {
            agent_run_id: input.runId,
            purpose: input.purpose,
            work_item_id: input.workItemId
          },
          ...(input.effort ? { effort: input.effort } : {}),
          ...(outputSchema ? { outputSchema } : {})
        },
        turnStartSchema,
        15_000,
        signal
      )
      if (current.id && current.id !== started.turn.id)
        throw new UserFacingError(
          `${agent} returned mismatched ${input.artifactLabel} Turn events.`
        )
      current.id = started.turn.id
      if (started.turn.status !== 'inProgress')
        current.finish(
          started.turn.status === 'completed'
            ? undefined
            : turnFailure(agent, input.artifactLabel, started.turn.error?.message, 'start')
        )
      await completed
      return current.assistantText
    } finally {
      if (active === current) active = undefined
    }
  }

  try {
    await runTurn(input.inspectionPrompt)
    await assertRepositoryInspected(toolCalls, input.cwd, agent, input.artifactLabel)
    const assistantText = await runTurn(input.resultPrompt, input.outputSchema)
    return { assistantText, toolCalls }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    unsubscribe()
    void process
      .request('thread/unsubscribe', { threadId }, emptyResultSchema, 5_000)
      .catch(() => undefined)
  }
}

function turnFailure(
  agent: string,
  artifactLabel: string,
  detail: string | undefined,
  phase: string
): Error {
  const message = detail?.replace(/\s+/g, ' ').trim().slice(0, 220)
  return new UserFacingError(
    message
      ? `${agent} could not ${phase} the ${artifactLabel}: ${message}`
      : `${agent} did not ${phase} the ${artifactLabel} Turn.`
  )
}
