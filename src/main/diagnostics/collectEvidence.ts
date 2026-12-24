import { UserFacingError } from '../UserFacingError.ts'
import { errorCode } from '../errorCode.ts'
import { git } from '../repository/git.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { ConversationRecord } from '../../shared/conversations.ts'
import type { PerformanceSnapshot } from '../../shared/performance.ts'

interface GitChanges {
  status: string
  committedDiff: string
  workingTreeDiff: string
  untrackedDiffs: string[]
  limitations: string[]
}
interface WorkItemEvidence extends WorkItemData {
  snapshot: 'in-progress' | 'saved'
  currentGit: GitChanges | { unavailable: string }
}
export interface DiagnosticEvidence {
  workItems: WorkItemEvidence[]
  conversations: ConversationRecord[]
  performance?: PerformanceSnapshot
  limitations: string[]
}

export type DiagnosticDirectory = (projectId: string, workItemId: string) => Promise<string>

async function gitChanges(cwd: string, base: string): Promise<GitChanges> {
  const signal = AbortSignal.timeout(3000)
  const read = (args: string[]): Promise<string> =>
    git(cwd, ['-c', 'core.fsmonitor=false', ...args], {
      timeout: 3000,
      maxBuffer: 1_000_000,
      signal
    })
  const [status, committedDiff, workingTreeDiff, untracked] = await Promise.all([
    read(['status', '--short']),
    read(['diff', '--no-ext-diff', '--no-textconv', `${base}..HEAD`]),
    read(['diff', '--no-ext-diff', '--no-textconv', 'HEAD']),
    read(['ls-files', '--others', '--exclude-standard', '-z'])
  ])
  const files = untracked.split('\0').filter(Boolean)
  const untrackedDiffs: string[] = []
  let size = 0
  for (const file of files.slice(0, 20)) {
    try {
      untrackedDiffs.push(
        await read([
          'diff',
          '--no-index',
          '--no-ext-diff',
          '--no-textconv',
          '--',
          '/dev/null',
          file
        ])
      )
    } catch (error) {
      if (
        errorCode(error) === 1 &&
        error instanceof Error &&
        'stdout' in error &&
        typeof error.stdout === 'string'
      )
        untrackedDiffs.push(error.stdout)
      else throw error
    }
    size += untrackedDiffs.at(-1)?.length ?? 0
    if (size > 1_000_000) break
  }
  return {
    status,
    committedDiff,
    workingTreeDiff,
    untrackedDiffs,
    limitations:
      files.length > untrackedDiffs.length
        ? ['Some untracked file diffs omitted: collection limit.']
        : []
  }
}

export async function collectEvidence(
  state: PersistedAppState,
  ids: string[],
  directory: DiagnosticDirectory,
  performanceSnapshot?: () => PerformanceSnapshot
): Promise<DiagnosticEvidence> {
  const workItems = await Promise.all(
    state.workItems
      .filter(({ id }) => ids.includes(id))
      .map(async (item): Promise<WorkItemEvidence> => {
        let currentGit: WorkItemEvidence['currentGit'] = {
          unavailable: 'Work Item has no dedicated workspace.'
        }
        if (item.workspace) {
          let timer: ReturnType<typeof setTimeout> | undefined
          try {
            const changes = directory(item.projectId, item.id).then((cwd) =>
              gitChanges(cwd, item.workspace!.baseCommit)
            )
            currentGit = await Promise.race([
              changes,
              new Promise<never>((_resolve, reject) => {
                timer = setTimeout(
                  () => reject(new UserFacingError('Git snapshot timed out.')),
                  3500
                )
              })
            ])
          } catch {
            currentGit = {
              unavailable:
                'Current Git changes unavailable: missing workspace, timeout, or Git collection limit.'
            }
          } finally {
            clearTimeout(timer)
          }
        }
        return {
          ...item,
          snapshot: [...item.implementationRuns, ...item.reviewRuns].some(({ status }) =>
            ['starting', 'active', 'paused'].includes(status)
          )
            ? 'in-progress'
            : 'saved',
          currentGit
        }
      })
  )
  return {
    workItems,
    conversations: state.conversations.filter(
      ({ workItemId }) => workItemId && ids.includes(workItemId)
    ),
    ...(performanceSnapshot ? { performance: performanceSnapshot() } : {}),
    limitations: [
      'Saved evidence may lag streamed activity. Git snapshots are not atomic with saved evidence.'
    ]
  }
}
