import { isAbsolute, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import { executionProposalSchema, type ExecutionProposal } from '../../shared/executionProposal.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { OwnedProcess } from '../providers/OwnedProcess.ts'
import {
  codexAgentRunMessageSchema,
  emptyResultSchema,
  threadStartSchema,
  turnStartSchema,
  type CodexCommandExecution
} from '../providers/protocol.ts'
import {
  buildExecutionProposalEstimatePrompt,
  buildExecutionProposalInspectionPrompt,
  executionProposalInstructions
} from './executionProposalPrompt.ts'

type LocalProviderId = Exclude<ProviderId, 'codex'>

export interface CodexExecutionProposalInput {
  cwd: string
  model: string
  port: number
  provider: LocalProviderId
  runId: string
  workItemDescription: string
  workItemId: string
  workItemName: string
}

export interface CodexExecutionProposalResult {
  proposal: ExecutionProposal
  toolCalls: CodexCommandExecution[]
}

interface ActiveTurn {
  assistantText: string
  completed: Promise<void>
  finish: (error?: Error) => void
  id?: string
}

const timeoutMs = 180_000
const executionProposalThreadStartSchema = threadStartSchema.extend({
  thread: z.object({
    id: z.string().min(1).max(200),
    cwd: z.string().max(4096),
    model: z.string().min(1).max(200),
    modelProvider: z.string().min(1).max(200)
  })
})

export async function runCodexExecutionProposal(
  process: OwnedProcess,
  input: CodexExecutionProposalInput,
  signal: AbortSignal,
  onToolCall: (toolCall: CodexCommandExecution) => void = () => {}
): Promise<CodexExecutionProposalResult> {
  const modelProvider = `ai_agile_${input.provider}`
  const { thread } = await process.request(
    'thread/start',
    {
      approvalPolicy: 'on-request',
      config: {
        model_providers: {
          [modelProvider]: {
            name: input.provider === 'ollama' ? 'Ollama' : 'LM Studio',
            base_url: `http://127.0.0.1:${input.port}/v1`,
            wire_api: 'responses'
          }
        },
        project_doc_max_bytes: 0
      },
      cwd: input.cwd,
      developerInstructions: executionProposalInstructions,
      ephemeral: true,
      model: input.model,
      modelProvider,
      personality: 'none',
      sandbox: 'read-only',
      serviceName: 'ai_agile',
      threadSource: 'ai-agile-execution-proposal'
    },
    executionProposalThreadStartSchema,
    15_000,
    signal
  )
  if (
    thread.cwd !== input.cwd ||
    thread.model !== input.model ||
    thread.modelProvider !== modelProvider
  )
    throw new Error('Codex started the execution proposal with unexpected metadata.')

  const repository = resolve(input.cwd)
  const isRepositoryPath = (path: string, includeRoot: boolean): boolean => {
    const fromRepository = relative(repository, resolve(input.cwd, path))
    return (
      (includeRoot || fromRepository !== '') &&
      fromRepository !== '..' &&
      !fromRepository.startsWith(`..${sep}`) &&
      !isAbsolute(fromRepository)
    )
  }
  const isReadOnlyRepositoryCommand = (command: string): boolean => {
    const trimmed = command.trim()
    if (trimmed === 'git ls-files') return true
    return (
      /^(?:Get-Content|cat|rg)(?:\s|$)/i.test(trimmed) &&
      !/[;&|><`\r\n]/.test(trimmed) &&
      !trimmed.includes('$(') &&
      !/(?:^|\s)(?:[A-Za-z]:[\\/]|\\\\|\/|~[\\/]|\.\.[\\/])/.test(trimmed)
    )
  }
  const toolCalls: CodexCommandExecution[] = []
  let active: ActiveTurn | undefined
  let terminalError: Error | undefined
  const unsubscribe = process.onMessage((value) => {
    const parsed = codexAgentRunMessageSchema.safeParse(value)
    if (!parsed.success || parsed.data.params.threadId !== thread.id) return false
    const message = parsed.data
    if (message.method === 'turn/completed') {
      if (!active || (active.id && message.params.turn.id !== active.id)) return false
      active.id = message.params.turn.id
      active.finish(
        message.params.turn.status === 'completed'
          ? undefined
          : new Error('Codex did not complete the execution proposal Turn.')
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
    interrupt(new Error('Codex execution proposal generation was cancelled.'))
  const timer = setTimeout(
    () => interrupt(new Error('Codex execution proposal generation timed out.')),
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
            purpose: 'execution_proposal',
            work_item_id: input.workItemId
          },
          ...(outputSchema ? { outputSchema } : {})
        },
        turnStartSchema,
        15_000,
        signal
      )
      if (current.id && current.id !== started.turn.id)
        throw new Error('Codex returned mismatched execution proposal Turn events.')
      current.id = started.turn.id
      if (started.turn.status !== 'inProgress')
        current.finish(
          started.turn.status === 'completed'
            ? undefined
            : new Error('Codex did not start the execution proposal Turn.')
        )
      await completed
      return current.assistantText
    } finally {
      if (active === current) active = undefined
    }
  }

  try {
    await runTurn(buildExecutionProposalInspectionPrompt(input))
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
      throw new Error('Codex did not list repository files before estimating.')
    const readFiles = completedCalls.flatMap(({ commandActions }) =>
      commandActions
        .filter((action) => action.type === 'read')
        .map(({ path }) => resolve(input.cwd, path))
        .filter((path) => isRepositoryPath(path, false))
    )
    const unknownReads = completedCalls.flatMap(({ commandActions }) =>
      commandActions.filter(
        (action) =>
          action.type === 'unknown' &&
          /^(?:Get-Content|cat)(?:\s|$)/i.test(action.command.trim()) &&
          isReadOnlyRepositoryCommand(action.command)
      )
    )
    if (!readFiles.length && !unknownReads.length)
      throw new Error('Codex did not inspect relevant repository files before estimating.')

    const assistantText = await runTurn(
      buildExecutionProposalEstimatePrompt(input),
      z.toJSONSchema(executionProposalSchema)
    )
    const trimmed = assistantText.trim()
    const json = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? trimmed
    try {
      return {
        proposal: executionProposalSchema.parse(JSON.parse(json)),
        toolCalls
      }
    } catch {
      throw new Error('Codex did not return a valid execution proposal.')
    }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    unsubscribe()
    void process
      .request('thread/unsubscribe', { threadId: thread.id }, emptyResultSchema, 5_000)
      .catch(() => undefined)
  }
}
