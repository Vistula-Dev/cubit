import { z } from 'zod'

export const executionProposalSchema = z
  .object({
    difficulty: z
      .enum(['trivial', 'easy', 'medium', 'high', 'very_high', 'monumental', 'absurd'])
      .describe(
        'Qualitative impact of the complete requested change, or absurd when no grounded outcome or implementation boundary exists for the current project without inventing requirements.'
      ),
    modelCategory: z
      .enum(['fast', 'balanced', 'strong', 'colossal'])
      .describe('Generic implementation-model capability recommendation.'),
    reasoningEffort: z
      .enum(['low', 'medium', 'high', 'very_high'])
      .describe('Reasoning depth required to implement the complete requested change safely.'),
    rationale: z
      .string()
      .min(1)
      .describe('Terse justification covering scope, risk, model, reasoning, and time choices.'),
    uncertainty: z
      .enum(['low', 'medium', 'high'])
      .describe('Estimate uncertainty based on material gaps in task and repository context.'),
    missingContext: z
      .string()
      .describe(
        'Specific missing information that would improve the estimate, or an empty string.'
      ),
    executionLimits: z
      .object({
        wallClockMinutes: z
          .number()
          .int()
          .positive()
          .describe('Realistic hard implementation budget in whole minutes, including testing.')
      })
      .describe('Hard limits proposed for the implementation stage.')
      .strict()
  })
  .strict()

export type ExecutionProposal = z.infer<typeof executionProposalSchema>
export type ExecutionLimits = ExecutionProposal['executionLimits']
