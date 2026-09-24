import { z } from 'zod'
import { executionProposalSchema, type ExecutionProposal } from '../../shared/executionProposal.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { OwnedProcess } from '../providers/OwnedProcess.ts'
import type { CodexCommandExecution } from '../providers/protocol.ts'
import { runCodexReadOnly } from './CodexReadOnlyRun.ts'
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

export async function runCodexExecutionProposal(
  process: OwnedProcess,
  input: CodexExecutionProposalInput,
  signal: AbortSignal,
  onToolCall: (toolCall: CodexCommandExecution) => void = () => {}
): Promise<CodexExecutionProposalResult> {
  const result = await runCodexReadOnly(
    process,
    {
      artifactLabel: 'execution proposal',
      cwd: input.cwd,
      developerInstructions: executionProposalInstructions,
      inspectionPrompt: buildExecutionProposalInspectionPrompt(input),
      model: input.model,
      outputSchema: z.toJSONSchema(executionProposalSchema),
      port: input.port,
      provider: input.provider,
      purpose: 'execution_proposal',
      resultPrompt: buildExecutionProposalEstimatePrompt(input),
      runId: input.runId,
      threadSource: 'ai-agile-execution-proposal',
      workItemId: input.workItemId
    },
    signal,
    onToolCall
  )
  const trimmed = result.assistantText.trim()
  const json = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? trimmed
  try {
    return {
      proposal: executionProposalSchema.parse(JSON.parse(json)),
      toolCalls: result.toolCalls
    }
  } catch {
    throw new Error('Codex did not return a valid execution proposal.')
  }
}
