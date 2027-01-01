import { z } from 'zod'
import type { Idea } from './ideas.ts'

/** Whether the discussion may read the Project that is attached to its Idea. */
const project = z.boolean()

/** What one discussion of an Idea may know. Every mode includes the objective and is read-only. */
export const discussionContextSchema = z.discriminatedUnion('mode', [
  /** Also what the other discussions said, the adopted decisions and the tracked questions. */
  z.object({ mode: z.literal('shared'), project }).strict(),
  /** Also the adopted decisions and, if wanted, the tracked questions. */
  z.object({ mode: z.literal('decisionsOnly'), project, questions: z.boolean() }).strict(),
  /** Nothing else that came out of the Idea. */
  z.object({ mode: z.literal('independent'), project }).strict()
])
export type DiscussionContext = z.infer<typeof discussionContextSchema>
export type DiscussionContextMode = DiscussionContext['mode']

export const discussionContextNames: Record<DiscussionContextMode, string> = {
  shared: 'Shared Idea context',
  decisionsOnly: 'Decisions only',
  independent: 'Independent assessment'
}

const defaultDiscussionContext: DiscussionContext = { mode: 'shared', project: true }

interface Discussion {
  discussionContext?: DiscussionContext
}

/** The context of a discussion. Only a choice that differs from the default has to be saved. */
export function discussionContextOf({ discussionContext }: Discussion): DiscussionContext {
  return discussionContext ?? defaultDiscussionContext
}

/** The Project that a discussion reads, or null if its Idea has none or it is not selected. */
export function discussionProjectId(
  { projectId }: Pick<Idea, 'projectId'>,
  discussion: Discussion
): string | null {
  return discussionContextOf(discussion).project ? projectId : null
}

/** What an agent that worked in one context would have to forget to work in another. */
export function isNarrowerContext(next: DiscussionContext, previous: DiscussionContext): boolean {
  const known = knowledge(next)
  return [...knowledge(previous)].some((part) => !known.has(part))
}

function knowledge(context: DiscussionContext): Set<string> {
  return new Set([
    ...(context.project ? ['project'] : []),
    ...(context.mode === 'shared' ? ['discussions'] : []),
    ...(context.mode === 'independent' ? [] : ['decisions']),
    ...(includesQuestions(context) ? ['questions'] : [])
  ])
}

export function includesQuestions(context: DiscussionContext): boolean {
  return context.mode === 'shared' || (context.mode === 'decisionsOnly' && context.questions)
}
