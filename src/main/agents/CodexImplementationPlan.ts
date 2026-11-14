import {
  implementationPlanSchema,
  type ImplementationPlan
} from '../../shared/implementationPlan.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
import type { CodexCommandExecution } from '../providers/protocol.ts'
import { runCodexReadOnly } from './CodexReadOnlyRun.ts'
import {
  buildImplementationPlanInspectionPrompt,
  buildImplementationPlanPrompt,
  buildLocalImplementationPlanPrompt,
  buildLocalImplementationPlanReviewPrompt,
  implementationPlanInstructions,
  localImplementationPlanQualityIssues,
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
  process: AgentRuntimeProcess,
  input: CodexImplementationPlanInput,
  signal: AbortSignal,
  onToolCall: (toolCall: CodexCommandExecution) => void = () => {}
): Promise<CodexImplementationPlanResult> {
  const local = input.provider === 'ollama' || input.provider === 'lmstudio'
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
      resultPrompt: local
        ? buildLocalImplementationPlanPrompt(input)
        : buildImplementationPlanPrompt(input),
      reviewResult: local
        ? (draft) => {
            const issues = localImplementationPlanQualityIssues(draft, input)
            return issues.length
              ? buildLocalImplementationPlanReviewPrompt(input, issues)
              : undefined
          }
        : undefined,
      runId: input.runId,
      threadSource: 'cubit-implementation-plan',
      workItemId: input.workItemId
    },
    signal,
    onToolCall
  )
  const plan = implementationPlanSchema.safeParse(result.assistantText.trim())
  if (!plan.success) throw new Error('Codex did not return a valid implementation plan.')
  if (local) {
    const issues = localImplementationPlanQualityIssues(plan.data, input)
    if (issues.length)
      throw new Error(`The local model did not produce an acceptable plan: ${issues[0]}`)
  }
  return { plan: plan.data, toolCalls: result.toolCalls }
}
