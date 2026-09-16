import { z } from 'zod'

export const executionProposalSchema = z
  .object({
    difficulty: z
      .enum(['trivial', 'easy', 'medium', 'high', 'very_high', 'monumental', 'absurd'])
      .describe(
        'Complete-change impact: easy includes one coherent change following existing patterns across several files; medium requires multiple meaningfully interacting mechanics or a non-trivial migration/integration; absurd includes an unrelated named product or physical act with no stated or repository-supported interface. If the rationale says unrelated or no project relationship, this field must be absurd, not a normal tier. Treat the Work Item as a repository change, not application record data unless explicitly requested.'
      ),
    modelCategory: z
      .enum(['fast', 'balanced', 'strong', 'colossal'])
      .describe(
        'Implementation-model recommendation: balanced handles bounded features spanning model and UI; strong requires broad cross-cutting work, unfamiliar integrations, security/data concerns, or material ambiguity.'
      ),
    reasoningEffort: z
      .enum(['low', 'medium', 'high', 'very_high'])
      .describe(
        'Implementation reasoning: low includes ordinary propagation of one field through existing patterns; high requires architectural, data, security, concurrency, external-system, or migration reasoning.'
      ),
    rationale: z
      .string()
      .min(1)
      .describe('Terse justification covering scope, risk, model, reasoning, and time choices.'),
    uncertainty: z
      .enum(['low', 'medium', 'high'])
      .describe(
        'Estimate uncertainty: medium for unresolved choices within one general feature boundary; high when multiple realistic interpretations cross system boundaries or differ by several effort tiers, even when each is grounded; low only when behavior, scope, and material constraints are specified or established by repository evidence.'
      ),
    missingContext: z
      .string()
      .describe(
        'The smallest one to three unresolved decisions that could materially change implementation, estimate, or acceptance tests; for high uncertainty, identify the divergent interpretation or scope fork; empty only when none remain, never "none" or "N/A".'
      ),
    executionLimits: z
      .object({
        wallClockMinutes: z
          .number()
          .int()
          .positive()
          .describe(
            'Realistic hard implementation budget in whole minutes, including testing; one optional field using existing patterns is 45-90 minutes.'
          )
      })
      .describe('Hard limits proposed for the implementation stage.')
      .strict()
  })
  .strict()

export type ExecutionProposal = z.infer<typeof executionProposalSchema>
export type ExecutionLimits = ExecutionProposal['executionLimits']
