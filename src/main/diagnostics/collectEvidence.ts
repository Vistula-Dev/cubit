import { UserFacingError } from '../UserFacingError.ts'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { PersistedAppState } from '../persistence/schemas.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { ConversationRecord } from '../../shared/conversations.ts'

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
  limitations: string[]
}

export type DiagnosticDirectory = (projectId: string, workItemId: string) => Promise<string>
const execute = promisify(execFile)

async function gitChanges(cwd: string, base: string): Promise<GitChanges> {
  const signal = AbortSignal.timeout(3000)
  const git = async (args: string[]): Promise<string> =>
    (
      await execute('git', ['-c', 'core.fsmonitor=false', ...args], {
        cwd,
        windowsHide: true,
        timeout: 3000,
        maxBuffer: 1_000_000,
        signal
      })
    ).stdout
  const [status, committedDiff, workingTreeDiff, untracked] = await Promise.all([
    git(['status', '--short']),
    git(['diff', '--no-ext-diff', '--no-textconv', `${base}..HEAD`]),
    git(['diff', '--no-ext-diff', '--no-textconv', 'HEAD']),
    git(['ls-files', '--others', '--exclude-standard', '-z'])
  ])
  const files = untracked.split('\0').filter(Boolean)
  const untrackedDiffs: string[] = []
  let size = 0
  for (const file of files.slice(0, 20)) {
    try {
      untrackedDiffs.push(
        await git(['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--', '/dev/null', file])
      )
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 1 &&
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
  directory: DiagnosticDirectory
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
    limitations: [
      'Saved evidence may lag streamed activity. Git snapshots are not atomic with saved evidence.'
    ]
  }
}
