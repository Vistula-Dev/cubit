import { UserFacingError } from '../UserFacingError.ts'
import { z } from 'zod'
import {
  difficultyEstimateSchema,
  type DifficultyEstimate
} from '../../shared/difficultyEstimate.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
import type { CodexCommandExecution } from '../providers/protocol.ts'
import { runReadOnly } from './readOnlyRun.ts'
import {
  buildDifficultyEstimateResultPrompt,
  buildDifficultyEstimateInspectionPrompt,
  difficultyEstimateInstructions
} from './difficultyEstimatePrompt.ts'

export interface CodexDifficultyEstimateInput {
  cwd: string
  model: string
  port?: number
  effort?: string
  provider: ProviderId
  runId: string
  workItemDescription: string
  workItemId: string
  workItemName: string
}

export interface CodexDifficultyEstimateResult {
  estimate: DifficultyEstimate
  toolCalls: CodexCommandExecution[]
}

export async function runCodexDifficultyEstimate(
  process: AgentRuntimeProcess,
  input: CodexDifficultyEstimateInput,
  signal: AbortSignal,
  onToolCall: (toolCall: CodexCommandExecution) => void = () => {}
): Promise<CodexDifficultyEstimateResult> {
  const result = await runReadOnly(
    process,
    {
      artifactLabel: 'difficulty estimate',
      cwd: input.cwd,
      developerInstructions: difficultyEstimateInstructions,
      inspectionPrompt: buildDifficultyEstimateInspectionPrompt(input),
      model: input.model,
      effort: input.effort,
      outputSchema: z.toJSONSchema(difficultyEstimateSchema),
      port: input.port,
      provider: input.provider,
      purpose: 'difficulty_estimate',
      resultPrompt: buildDifficultyEstimateResultPrompt(input),
      runId: input.runId,
      threadSource: 'cubit-difficulty-estimate',
      workItemId: input.workItemId
    },
    signal,
    onToolCall
  )
  const trimmed = result.assistantText.trim()
  const json = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? trimmed
  try {
    return {
      estimate: difficultyEstimateSchema.parse(JSON.parse(json)),
      toolCalls: result.toolCalls
    }
  } catch {
    throw new UserFacingError('Codex did not return a valid difficulty estimate.')
  }
}
