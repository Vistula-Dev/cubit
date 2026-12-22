import { UserFacingError } from '../UserFacingError.ts'
import { z } from 'zod'
import {
  difficultyEstimateSchema,
  type DifficultyEstimate
} from '../../shared/difficultyEstimate.ts'
import type { ConversationModelTarget } from '../../shared/conversations.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
import type { RuntimeCommandExecution } from '../providers/runtimeMessages.ts'
import { runReadOnly, type ReadOnlyConnection } from '../providers/readOnlyRun.ts'
import {
  buildDifficultyEstimateResultPrompt,
  buildDifficultyEstimateInspectionPrompt,
  difficultyEstimateInstructions
} from './prompts/difficultyEstimatePrompt.ts'

export interface DifficultyEstimateInput {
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

export interface DifficultyEstimateResult {
  estimate: DifficultyEstimate
  toolCalls: RuntimeCommandExecution[]
}

export async function runDifficultyEstimate(
  process: AgentRuntimeProcess,
  input: DifficultyEstimateInput,
  signal: AbortSignal,
  onToolCall: (toolCall: RuntimeCommandExecution) => void = () => {}
): Promise<DifficultyEstimateResult> {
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
    throw new UserFacingError('The agent did not return a valid difficulty estimate.')
  }
}

/** Connects the chosen model for one difficulty estimate and disconnects it afterwards. */
export async function estimateDifficulty(
  connect: (
    target: ConversationModelTarget,
    cwd: string,
    signal: AbortSignal
  ) => Promise<ReadOnlyConnection>,
  {
    target,
    ...input
  }: Pick<
    DifficultyEstimateInput,
    'cwd' | 'runId' | 'workItemId' | 'workItemName' | 'workItemDescription'
  > & { target: ConversationModelTarget },
  signal: AbortSignal
): Promise<DifficultyEstimate> {
  const connection = await connect(target, input.cwd, signal)
  try {
    const { estimate } = await runDifficultyEstimate(
      connection.process,
      {
        ...input,
        model: target.modelId,
        effort: target.effort ?? undefined,
        provider: target.providerId,
        port: connection.port
      },
      signal
    )
    return estimate
  } finally {
    await connection.close()
  }
}
