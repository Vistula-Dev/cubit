import { z } from 'zod'
import { externalTaskSchema } from './externalTask.ts'

export const stageSuggestionSchema = z.object({
  stage: z.enum(['Backlog', 'In progress', 'Review', 'Done']).nullable(),
  reason: z.string(),
  status: z.string(),
  url: externalTaskSchema.shape.url,
  pullRequests: z.array(
    z.object({
      number: z.number(),
      title: z.string(),
      url: z.url(),
      state: z.enum(['open', 'closed', 'merged'])
    })
  ),
  branches: z.array(z.object({ name: z.string(), url: z.url(), commits: z.number() })),
  unchecked: z.array(z.string())
})
export type StageSuggestion = z.infer<typeof stageSuggestionSchema>
