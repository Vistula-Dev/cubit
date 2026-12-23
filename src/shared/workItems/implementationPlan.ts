import { z } from 'zod'

export const implementationPlanSections = [
  'Scope',
  'Relevant code',
  'Implementation steps',
  'Validation strategy',
  'Risks',
  'Unresolved questions',
  'Limitations',
  'Assumptions'
] as const

export const implementationPlanMaxLength = 100_000

export const implementationPlanSchema = z
  .string()
  .max(implementationPlanMaxLength)
  .refine((value) => value.trim().length > 0, 'Implementation Plan Markdown is required.')

export type ImplementationPlan = z.infer<typeof implementationPlanSchema>
export type ImplementationPlanSection = (typeof implementationPlanSections)[number]
