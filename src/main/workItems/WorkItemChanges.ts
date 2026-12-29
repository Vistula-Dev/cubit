import { createHash } from 'node:crypto'
import type { Stats } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ChangedFile, ChangeSet } from '../../shared/workItems/changeSet.ts'
import { mapConcurrently } from '../mapConcurrently.ts'
import {
  hasOversizedDiff,
  renamedFilesBetween,
  showableNewFiles,
  snapshotTree,
  worktreeStatus,
  type FileChange,
  type WorktreeStatus
} from '../repository/workspaceChanges.ts'

interface ChangesSubject {
  cwd: string
  baseCommit: string
  /** The last accepted commit, or the base commit before the first acceptance. */
  acceptedCommit: string
}

interface DescribedChanges {
  changeSet: ChangeSet
  /** Git cannot return these changes within the output limit, so accepting them would fail. */
  tooLarge: boolean
}

export interface WorkspaceChangeState extends DescribedChanges {
  /** Null while no branch is checked out. */
  branch: string | null
  /** Files to commit or move before another branch can be checked out, including staged ones. */
  unsavedFiles: number
}

const statConcurrency = 16

function fileStats(cwd: string, paths: string[]): Promise<Array<Stats | null>> {
  return mapConcurrently(paths, statConcurrency, (path) => lstat(join(cwd, path)).catch(() => null))
}

/** Lists what acceptance covers. It never takes the index lock, because an agent may use Git. */
export class WorkItemChanges {
  /** The last description of each worktree, which stays valid while its cheap status is the same. */
  private readonly described = new Map<
    string,
    { fingerprint: string; value: Promise<DescribedChanges> }
  >()

  async read(subject: ChangesSubject): Promise<WorkspaceChangeState> {
    const { cwd, baseCommit, acceptedCommit } = subject
    const status = await worktreeStatus(cwd)
    const stats = await fileStats(cwd, status.paths)
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          baseCommit,
          acceptedCommit,
          status.output,
          stats.map((stat) => stat && [stat.size, stat.mtimeMs, stat.ctimeMs])
        ])
      )
      .digest('hex')
    let entry = this.described.get(cwd)
    if (entry?.fingerprint !== fingerprint) {
      const next = { fingerprint, value: this.describe(subject, status) }
      this.described.set(cwd, next)
      next.value.catch(() => {
        if (this.described.get(cwd) === next) this.described.delete(cwd)
      })
      entry = next
    }
    return {
      branch: status.branch,
      unsavedFiles: status.paths.length,
      ...(await entry.value)
    }
  }

  private async describe(
    { cwd, baseCommit, acceptedCommit }: ChangesSubject,
    { head, untracked }: WorktreeStatus
  ): Promise<DescribedChanges> {
    const tree = await snapshotTree(cwd)
    const [sinceAccepted, uncommitted, accepted, tooLarge] = await Promise.all([
      renamedFilesBetween(cwd, acceptedCommit, tree),
      renamedFilesBetween(cwd, head, tree),
      renamedFilesBetween(cwd, baseCommit, acceptedCommit),
      hasOversizedDiff(cwd, baseCommit)
    ])
    const names = ({ path, previousPath }: FileChange): string[] =>
      previousPath ? [path, previousPath] : [path]
    const listed = new Set(sinceAccepted.flatMap(names))
    // An edit can undo a saved version, which acceptance commits although nothing differs in total.
    const added = [...sinceAccepted, ...uncommitted.filter(({ path }) => !listed.has(path))]
    const changes = [
      ...added.map((change) => ({ ...change, group: 'new' as const })),
      ...accepted.map((change) => ({ ...change, group: 'accepted' as const }))
    ]
    const stats = await fileStats(
      cwd,
      changes.map(({ path }) => path)
    )
    const uncommittedNames = new Set(uncommitted.flatMap(names))
    const untrackedNames = new Set(untracked)
    const files = changes.map((change, index): ChangedFile => {
      const isNew = change.group === 'new'
      return {
        ...change,
        uncommitted: isNew && names(change).some((name) => uncommittedNames.has(name)),
        untracked: isNew && untrackedNames.has(change.path),
        sizeBytes: stats[index]?.size ?? 0,
        contentShown: true
      }
    })
    const newFiles = files.filter((file) => file.untracked)
    const shown = showableNewFiles(newFiles.map(({ sizeBytes }) => sizeBytes))
    newFiles.forEach((file, index) => {
      file.contentShown = shown[index]
    })
    const id = createHash('sha256')
      .update([baseCommit, acceptedCommit, head, tree].join('\n'))
      .digest('hex')
    return { changeSet: { id, files }, tooLarge }
  }
}
