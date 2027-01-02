import { z } from 'zod'

/** The most requirements, and the most criteria, that one request may allocate. */
export const specificationIdsPerRequest = 100

export const specificationCountersSchema = z
  .object({
    requirement: z.number().int().nonnegative(),
    criterion: z.number().int().nonnegative()
  })
  .strict()
export type SpecificationCounters = z.infer<typeof specificationCountersSchema>

export const specificationRecordIdSchema = z
  .object({
    id: z.uuid(),
    number: z.number().int().positive()
  })
  .strict()
export type SpecificationRecordId = z.infer<typeof specificationRecordIdSchema>

interface NumberedSpecificationContent {
  requirements: Array<{
    number: number
    acceptanceCriteria: Array<{ number: number }>
  }>
}

export function formatRequirementNumber(number: number): string {
  return `R-${String(number).padStart(3, '0')}`
}

export function formatCriterionNumber(number: number): string {
  return `AC-${String(number).padStart(3, '0')}`
}

export function formatRequirementLabel(requirement: { number: number; text: string }): string {
  return `${formatRequirementNumber(requirement.number)} · ${requirement.text}`
}

export function highestSpecificationCounters(source: {
  specificationCounters?: SpecificationCounters
  revisions: Array<{ content: NumberedSpecificationContent }>
  generatedSpecification?: { content: NumberedSpecificationContent }
}): SpecificationCounters {
  let requirement = source.specificationCounters?.requirement ?? 0
  let criterion = source.specificationCounters?.criterion ?? 0
  const contents = [
    ...source.revisions.map((revision) => revision.content),
    ...(source.generatedSpecification ? [source.generatedSpecification.content] : [])
  ]
  for (const content of contents) {
    for (const item of content.requirements) {
      if (item.number > requirement) requirement = item.number
      for (const ac of item.acceptanceCriteria) {
        if (ac.number > criterion) criterion = ac.number
      }
    }
  }
  return { requirement, criterion }
}
