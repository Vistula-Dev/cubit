import { z } from 'zod'

export const changedFileSchema = z
  .object({
    path: z.string().min(1).max(4096),
    /** The name before a rename. */
    previousPath: z.string().min(1).max(4096).nullable(),
    kind: z.enum(['added', 'modified', 'deleted', 'renamed']),
    /** Whether the change was made since the last acceptance or is part of an accepted one. */
    group: z.enum(['new', 'accepted']),
    uncommitted: z.boolean(),
    untracked: z.boolean(),
    /** The size in the worktree now, which is 0 for a file that is not there. */
    sizeBytes: z.number().int().nonnegative(),
    /** False for a new file that is too large to show. */
    contentShown: z.boolean()
  })
  .strict()
export type ChangedFile = z.infer<typeof changedFileSchema>

export const changeSetSchema = z
  .object({
    /** Changes with every commit and whenever a listed file changes, appears or disappears. */
    id: z.string().regex(/^[0-9a-f]{64}$/),
    files: z.array(changedFileSchema).max(200_000)
  })
  .strict()
export type ChangeSet = z.infer<typeof changeSetSchema>

/** Whether the changes of a Work Item can be accepted, or why not. */
export const changeStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('working') }).strict(),
  z.object({ state: z.literal('ready') }).strict(),
  z.object({ state: z.literal('none') }).strict(),
  z
    .object({
      state: z.literal('unavailable'),
      reason: z.string().min(1).max(10_000),
      /** Set when the worktree is on a branch other than the recorded one. */
      otherBranch: z
        .object({
          current: z.string().min(1),
          recorded: z.string().min(1),
          /** What to do before switching back, or null when that is possible now. */
          blocker: z.string().min(1).nullable()
        })
        .strict()
        .optional()
    })
    .strict()
])
export type ChangeStatus = z.infer<typeof changeStatusSchema>

/** The files that an acceptance would add to what was accepted before. */
export function newChanges(changeSet: ChangeSet | null): ChangedFile[] {
  return changeSet?.files.filter(({ group }) => group === 'new') ?? []
}
