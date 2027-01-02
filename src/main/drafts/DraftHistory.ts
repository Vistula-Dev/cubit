import type { JsonValue } from '../../shared/drafts.ts'
import type { HistoryDirection } from '../../shared/liveDrafts.ts'
import { sameValue } from '../../shared/sameValue.ts'

interface DraftStep {
  field: string
  before: JsonValue
  after: JsonValue
}

const maxSteps = 100
/** Continuous typing arrives at most one second apart, because a window collects it before sending. */
const quickMs = 1200

/** Whether `next` is `previous` with text added in one place. */
function addsText(previous: JsonValue, next: JsonValue): boolean {
  if (typeof previous !== 'string' || typeof next !== 'string') return false
  if (next.length < previous.length) return false
  let start = 0
  while (start < previous.length && previous[start] === next[start]) start++
  return next.endsWith(previous.slice(start))
}

/** Joining must never lose text that only existed between the two edits. */
function joinsWithoutLoss({ before, after }: DraftStep, next: JsonValue): boolean {
  return addsText(after, next) || (addsText(after, before) && addsText(next, after))
}

/** A save removes the outer spaces of some texts, so they do not count as a change. */
function matches(current: JsonValue, expected: JsonValue): boolean {
  if (typeof current === 'string' && typeof expected === 'string')
    return current.trim() === expected.trim()
  return sameValue(current, expected)
}

/** The edits of one draft that Undo can take back, across all of its fields, views and windows. */
export class DraftHistory {
  private steps: Record<HistoryDirection, DraftStep[]> = { undo: [], redo: [] }
  /** When the newest step was last edited, or null when it accepts no more typing. */
  private typedAt: number | null = null

  /** Adds an edit made by the user. Quick typing in one field becomes one step. */
  record(step: DraftStep, now: number): void {
    if (sameValue(step.before, step.after)) return
    this.steps.redo = []
    const { undo } = this.steps
    const last = undo.at(-1)
    if (
      last?.field === step.field &&
      this.typedAt !== null &&
      now - this.typedAt <= quickMs &&
      sameValue(last.after, step.before) &&
      joinsWithoutLoss(last, step.after)
    ) {
      undo.pop()
      if (!sameValue(last.before, step.after)) undo.push({ ...last, after: step.after })
    } else undo.push(step)
    if (undo.length > maxSteps) undo.shift()
    this.typedAt = now
  }

  /** Later typing starts a new step. */
  endStep(): void {
    this.typedAt = null
  }

  /**
   * Moves one step back or forward and returns the value its field gets. Only fields in `current` can
   * change. A step whose field has another value by now is dropped, so that a value from outside this
   * history is never replaced.
   */
  take(
    direction: HistoryDirection,
    current: Record<string, JsonValue>
  ): { field: string; value: JsonValue } | null {
    this.endStep()
    const from = this.steps[direction]
    for (let index = from.length - 1; index >= 0; index--) {
      const step = from[index]
      if (!Object.hasOwn(current, step.field)) continue
      from.splice(index, 1)
      const [expected, value] =
        direction === 'undo' ? [step.after, step.before] : [step.before, step.after]
      if (!matches(current[step.field], expected)) continue
      this.steps[direction === 'undo' ? 'redo' : 'undo'].push(step)
      return { field: step.field, value }
    }
    return null
  }

  /** The fields that have a step in this direction. */
  fields(direction: HistoryDirection): string[] {
    return [...new Set(this.steps[direction].map(({ field }) => field))]
  }

  clear(): void {
    this.steps = { undo: [], redo: [] }
    this.endStep()
  }
}
