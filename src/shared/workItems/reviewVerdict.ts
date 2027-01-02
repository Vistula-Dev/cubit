import { z } from 'zod'
import type { ConversationTurn } from '../conversations.ts'
import type { Run } from './runs.ts'

export const reviewVerdictOutcomeSchema = z.enum(['noChangesNeeded', 'changesNeeded'])
export type ReviewVerdictOutcome = z.infer<typeof reviewVerdictOutcomeSchema>

/** Saved on the Review Turn that gave it, which names its Run. */
export const reviewVerdictSchema = z
  .object({
    outcome: reviewVerdictOutcomeSchema,
    recordedAt: z.iso.datetime(),
    /** The commit and tree that were in the worktree when the answer ended. */
    commit: z.string().min(1).max(64),
    tree: z.string().min(1).max(64)
  })
  .strict()
export type ReviewVerdict = z.infer<typeof reviewVerdictSchema>

type VerdictTurn = Pick<ConversationTurn, 'id' | 'runId' | 'reviewVerdict'>

export const reviewMarkerName = 'cubit-review-changes'
/** A marker never spans another comment, so a mention of its opening cannot hide report text. */
export const reviewMarker = new RegExp(
  `<!--\\s*${reviewMarkerName}\\b((?:(?!<!--)[\\s\\S])*?)-->`,
  'gi'
)

/** Reads the verdict only from the marker that ends an answer, and never guesses it. */
export function readReviewVerdict(answer: string): ReviewVerdictOutcome | null {
  const markers = [...answer.matchAll(reviewMarker)]
  const last = markers.at(-1)
  if (!last || answer.slice(last.index + last[0].length).trim()) return null
  const values = new Set(markers.map((marker) => marker[1].trim().toLowerCase()))
  if (values.size !== 1) return null
  const value = /^:\s*(required|none)$/.exec([...values][0])?.[1]
  if (!value) return null
  return value === 'required' ? 'changesNeeded' : 'noChangesNeeded'
}

/** The latest verdict of the current Review Run, or null where there is no verdict. */
export function currentVerdict(
  workItem: { reviewRuns: readonly Pick<Run, 'id'>[] },
  conversation: { turns: readonly VerdictTurn[] }
): ReviewVerdict | null {
  const runId = workItem.reviewRuns.at(-1)?.id
  if (!runId) return null
  return latestVerdict(conversation.turns, runId)
}

/** Whether a later message in a Review Run changed the verdict at this Turn. */
export function isVerdictUpdate(turns: readonly VerdictTurn[], turn: VerdictTurn): boolean {
  if (!turn.reviewVerdict || !turn.runId) return false
  const earlier = turns.slice(
    0,
    turns.findIndex(({ id }) => id === turn.id)
  )
  if (!earlier.some(({ runId }) => runId === turn.runId)) return false
  return latestVerdict(earlier, turn.runId)?.outcome !== turn.reviewVerdict.outcome
}

function latestVerdict(turns: readonly VerdictTurn[], runId: string): ReviewVerdict | null {
  return turns.findLast((turn) => turn.runId === runId && turn.reviewVerdict)?.reviewVerdict ?? null
}
