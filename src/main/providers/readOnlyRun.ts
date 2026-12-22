import { UserFacingError } from '../UserFacingError.ts'
import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { providerNames, type ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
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
const executeFile = promisify(execFile)
const readOnlyThreadStartSchema = threadStartSchema.extend({
  thread: z.object({
    id: z.string().min(1).max(200),
    cwd: z.string().max(4096).optional(),
    model: z.string().min(1).max(200).optional(),
    modelProvider: z.string().min(1).max(200).optional()
  })
})

export async function runReadOnly(
  process: AgentRuntimeProcess,
  input: ReadOnlyRunInput,
  signal: AbortSignal,
  onToolCall: (toolCall: RuntimeCommandExecution) => void = () => {}
): Promise<ReadOnlyRunResult> {
  // Local models run through Codex, so its name is the one to report for them.
  const local = input.provider === 'ollama' || input.provider === 'lmstudio'
  if (local && input.port === undefined) throw new UserFacingError('Local model port is required.')
  const modelProvider = local
    ? `cubit_${input.provider}`
    : input.provider === 'claude'
      ? 'anthropic'
      : 'openai'
  const agent = local ? providerNames.codex : providerNames[input.provider]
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
  if (
    (thread.cwd !== undefined && thread.cwd !== input.cwd) ||
    (thread.model !== undefined && thread.model !== input.model) ||
    (thread.modelProvider !== undefined && thread.modelProvider !== modelProvider) ||
    (local &&
      (thread.cwd === undefined ||
        thread.model === undefined ||
        thread.modelProvider === undefined))
  )
    throw new UserFacingError(
      `${agent} started the ${input.artifactLabel} with unexpected metadata.`
    )

  const repository = resolve(input.cwd)
  const isRepositoryPath = (path: string, includeRoot: boolean): boolean =>
    (includeRoot || path !== repository) && isInsideWorkspace(repository, path)
  const isReadOnlyRepositoryCommand = (command: string): boolean => {
    const trimmed = command.trim()
    if (trimmed === 'git ls-files') return true
    return (
      /^(?:Get-Content|cat|rg)(?:\s|$)/i.test(trimmed) &&
      !/[;&|><`$:\r\n]/.test(trimmed) &&
      !trimmed.includes('$(') &&
      !/(?:^|\s)(?:[A-Za-z]:[\\/]|\\\\|\/|~[\\/]|\.\.[\\/])/.test(trimmed)
    )
  }
  const isReadOnlyRepositoryInspectionCommand = (command: string): boolean => {
    const trimmed = command.trim()
    return (
      isReadOnlyRepositoryCommand(command) &&
      (/^(?:Get-Content|cat)(?:\s|$)/i.test(trimmed) ||
        (/^rg\s+/i.test(trimmed) && !/(?:^|\s)--files(?:\s|$)/i.test(trimmed)))
    )
  }
  const toolCalls: RuntimeCommandExecution[] = []
  let active: ActiveTurn | undefined
  let terminalError: Error | undefined
  const unsubscribe = process.onMessage((value) => {
    const parsed = readOnlyRunMessageSchema.safeParse(value)
    if (!parsed.success || parsed.data.params.threadId !== thread.id) return false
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
      const cwd = resolve(message.params.cwd ?? input.cwd)
      const actions = message.params.commandActions ?? []
      if (
        isRepositoryPath(cwd, true) &&
        actions.length > 0 &&
        actions.every((action) =>
          action.type === 'unknown'
            ? isReadOnlyRepositoryCommand(action.command)
            : !action.path || isRepositoryPath(resolve(cwd, action.path), true)
        )
      )
        process.approve(message.id)
      else process.decline(message.id)
    } else process.decline(message.id)
    return true
  })

  const interrupt = (error: Error): void => {
    terminalError = error
    active?.finish(error)
    if (active?.id)
      void process
        .request(
          'turn/interrupt',
          { threadId: thread.id, turnId: active.id },
          emptyResultSchema,
          5_000
        )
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
          threadId: thread.id,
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
    const completedCalls = toolCalls.filter(({ status }) => status === 'completed')
    if (
      !completedCalls.some(({ commandActions }) =>
        commandActions.some(
          (action) =>
            action.type === 'listFiles' ||
            (action.type === 'unknown' && action.command.trim() === 'git ls-files')
        )
      )
    )
      throw new UserFacingError(
        `${agent} did not list repository files before ${input.artifactLabel}.`
      )
    const inspectedRepository = completedCalls.some(({ commandActions, cwd }) =>
      commandActions.some((action) => {
        if (action.type === 'read') return isRepositoryPath(resolve(cwd, action.path), false)
        if (action.type === 'search')
          return (
            isRepositoryPath(resolve(cwd, action.path ?? '.'), true) &&
            !/(?:^|\s)--files(?:\s|$)/i.test(action.command)
          )
        return (
          action.type === 'unknown' &&
          isRepositoryPath(cwd, true) &&
          isReadOnlyRepositoryInspectionCommand(action.command)
        )
      })
    )
    // A repository without tracked files has nothing to read, so listing it is enough evidence.
    const hasTrackedFiles = await executeFile('git', ['ls-files'], {
      cwd: input.cwd,
      windowsHide: true
    }).then(
      ({ stdout }) => stdout.trim() !== '',
      () => true
    )
    if (!inspectedRepository && hasTrackedFiles)
      throw new UserFacingError(
        `${agent} did not inspect relevant repository files before ${input.artifactLabel}.`
      )

    const assistantText = await runTurn(input.resultPrompt, input.outputSchema)
    return { assistantText, toolCalls }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    unsubscribe()
    void process
      .request('thread/unsubscribe', { threadId: thread.id }, emptyResultSchema, 5_000)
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
