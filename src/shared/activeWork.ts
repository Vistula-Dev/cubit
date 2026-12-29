import { z } from 'zod'
import { providerIdSchema } from './providers.ts'

const activeWorkActivitySchema = z.enum([
  'estimating',
  'planning',
  'implementing',
  'reviewing',
  'checking',
  'committing',
  'pushing',
  'describing',
  'answering',
  'generating',
  'updating',
  'terminal'
])
export type ActiveWorkActivity = z.infer<typeof activeWorkActivitySchema>

const sourceId = z.string().min(1).nullable()

/** Something Cubit is doing now. It refers to records by ID, because their names can change. */
export const activeWorkSchema = z
  .object({
    id: z.string().min(1),
    activity: activeWorkActivitySchema,
    /** Whether it counts toward the limit of concurrent Runs. */
    usesRunPlace: z.boolean(),
    /** Whether it cannot continue until the user answers. */
    waiting: z.boolean(),
    projectId: sourceId,
    workItemId: sourceId,
    ideaId: sourceId,
    conversationId: sourceId,
    providerId: providerIdSchema.nullable(),
    /** The terminal session. */
    sessionId: sourceId,
    startedAt: z.iso.datetime()
  })
  .strict()
export type ActiveWork = z.infer<typeof activeWorkSchema>

export const activeWorkRequestSchema = z.object({ action: z.literal('list') }).strict()
export type ActiveWorkRequest = z.infer<typeof activeWorkRequestSchema>

export type ActiveWorkReply = { ok: true; work: ActiveWork[] } | { ok: false; error: string }

export interface ActiveWorkAPI {
  request: (request: ActiveWorkRequest) => Promise<ActiveWorkReply>
  onChanged: (listener: (work: ActiveWork[]) => void) => () => void
}

/** Looks up the current names of the records that active work refers to. */
export interface ActiveWorkNames {
  project: (id: string) => string | undefined
  workItem: (id: string) => string | undefined
}

/** Activities whose own name does not read well before the name of a Work Item. */
const phrases: Partial<Record<ActiveWorkActivity, string>> = {
  describing: 'describing the pull request for',
  generating: 'preparing changes for'
}

function elapsed(startedAt: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(startedAt)) / 60_000)
  if (minutes < 1) return 'just now'
  const format = new Intl.RelativeTimeFormat('en')
  return minutes < 60
    ? format.format(-minutes, 'minute')
    : format.format(-Math.floor(minutes / 60), 'hour')
}

function describeRun(run: ActiveWork, names: ActiveWorkNames, now: number): string {
  const project = run.projectId && names.project(run.projectId)
  const workItem = run.workItemId && names.workItem(run.workItemId)
  // A place is held before its Run is saved, so there may be nothing to name yet.
  if (!project || !workItem) return 'Another Run is starting.'
  const activity = phrases[run.activity] ?? run.activity
  return `${project} is ${activity} “${workItem}”. Started ${elapsed(run.startedAt, now)}.`
}

/** Says which Runs hold every place, so that the user knows what a new Run waits for. */
export function runLimitMessage(
  runs: readonly ActiveWork[],
  names: ActiveWorkNames,
  now: number
): string {
  const count = runs.length === 1 ? '1 Run is' : `${runs.length} Runs are`
  return [`${count} working.`, ...runs.map((run) => describeRun(run, names, now))].join(' ')
}
