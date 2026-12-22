import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { z } from 'zod'
import {
  difficultyEstimateSchema,
  type DifficultyEstimate
} from '../../shared/workItems/difficultyEstimate.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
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

export async function runDifficultyEstimate(
  process: AgentRuntimeProcess,
  input: DifficultyEstimateInput,
  signal: AbortSignal
): Promise<DifficultyEstimate> {
  const text = await runReadOnly(
    process,
    {
      cwd: input.cwd,
      developerInstructions: difficultyEstimateInstructions,
      inspectionPrompt: buildDifficultyEstimateInspectionPrompt(input),
      model: input.model,
      effort: input.effort,
      outputSchema: z.toJSONSchema(difficultyEstimateSchema),
      port: input.port,
      provider: input.provider,
      resultPrompt: buildDifficultyEstimateResultPrompt(input),
      runId: input.runId,
      workItemId: input.workItemId
    },
    signal
  )
  const trimmed = text.trim()
  const json = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? trimmed
  try {
    return difficultyEstimateSchema.parse(JSON.parse(json))
  } catch (error) {
    throw new UserFacingError('The agent did not return a valid difficulty estimate.', {
      cause: error
    })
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
    return await runDifficultyEstimate(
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
  } finally {
    await connection.close()
  }
}
