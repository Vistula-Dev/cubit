import {
  implementationPlanSchema,
  type ImplementationPlan
} from '../../shared/implementationPlan.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { OwnedProcess } from '../providers/OwnedProcess.ts'
import type { CodexCommandExecution } from '../providers/protocol.ts'
import { runCodexReadOnly } from './CodexReadOnlyRun.ts'
import {
  buildImplementationPlanInspectionPrompt,
  buildImplementationPlanPrompt,
  implementationPlanInstructions,
  type ImplementationPlanPromptInput
} from './implementationPlanPrompt.ts'

export interface CodexImplementationPlanInput extends ImplementationPlanPromptInput {
  cwd: string
  effort?: string
  model: string
  port?: number
  provider: ProviderId
  runId: string
  workItemId: string
}

export interface CodexImplementationPlanResult {
  plan: ImplementationPlan
  toolCalls: CodexCommandExecution[]
}

export async function runCodexImplementationPlan(
  process: OwnedProcess,
  input: CodexImplementationPlanInput,
  signal: AbortSignal,
  onToolCall: (toolCall: CodexCommandExecution) => void = () => {}
): Promise<CodexImplementationPlanResult> {
  const result = await runCodexReadOnly(
    process,
    {
      artifactLabel: 'implementation plan',
      cwd: input.cwd,
      developerInstructions: implementationPlanInstructions,
      effort: input.effort,
      inspectionPrompt: buildImplementationPlanInspectionPrompt(input),
      model: input.model,
      port: input.port,
      provider: input.provider,
      purpose: 'implementation_plan',
      resultPrompt: buildImplementationPlanPrompt(input),
      runId: input.runId,
      threadSource: 'ai-agile-implementation-plan',
      workItemId: input.workItemId
    },
    signal,
    onToolCall
  )
  return {
    plan: implementationPlanSchema.parse(result.assistantText.trim()),
    toolCalls: result.toolCalls
  }
}
