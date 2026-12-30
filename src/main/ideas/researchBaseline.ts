import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ResearchBaseline } from '../../shared/ideas/researchBaseline.ts'
import { errorCode } from '../errorCode.ts'
import { mapConcurrently } from '../mapConcurrently.ts'
import { git } from '../repository/git.ts'

// A slow or broken repository must not keep a Turn from starting.
const timeout = 10_000

export interface ObservedResearch {
  baseline: ResearchBaseline
  /** Whether commit or local changes differ by now, or undefined if Git cannot tell. */
  changed: () => Promise<boolean | undefined>
}

/** Reads what an Idea Turn finds in the live checkout. Never fails and never writes to it. */
export async function observeResearch(
  projectId: string,
  repositoryPath: string
): Promise<ObservedResearch> {
  const [head, files] = await readState(repositoryPath)
  return {
    baseline: {
      projectId,
      repositoryPath,
      source: 'live',
      head,
      uncommittedFiles: files?.length ?? null
    },
    changed: async () => {
      const [headNow, filesNow] = await readState(repositoryPath)
      const headsKnown = head.kind !== 'unknown' && headNow.kind !== 'unknown'
      if (headsKnown && head.commit !== headNow.commit) return true
      if (!files || !filesNow) return undefined
      if (files.join('\0') !== filesNow.join('\0')) return true
      return headsKnown ? false : undefined
    }
  }
}

function readState(cwd: string): Promise<[ResearchBaseline['head'], string[] | null]> {
  return Promise.all([readHead(cwd), readChanges(cwd)])
}

async function readHead(cwd: string): Promise<ResearchBaseline['head']> {
  try {
    const [name, commit] = await Promise.all([
      git(cwd, ['branch', '--show-current'], { timeout }).then((output) => output.trim()),
      commitOrNull(cwd)
    ])
    if (name) return { kind: 'branch', name, commit }
    return commit ? { kind: 'detached', commit } : { kind: 'unknown' }
  } catch {
    return { kind: 'unknown' }
  }
}

async function commitOrNull(cwd: string): Promise<string | null> {
  try {
    return (await git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'], { timeout })).trim()
  } catch (error) {
    // Git exits with 1 when the branch has no commits yet.
    if (errorCode(error) === 1) return null
    throw error
  }
}

/** Splits `git status -z`, in which the old name of a renamed file follows as a field of its own. */
function statusEntries(output: string): string[] {
  const fields = output.split('\0').filter(Boolean)
  const entries: string[] = []
  for (let index = 0; index < fields.length; index++) {
    entries.push(fields[index])
    if (/[RC]/.test(fields[index].slice(0, 2))) index++
  }
  return entries
}

/** One entry for each uncommitted file, which differs once the file is edited again. */
async function readChanges(cwd: string): Promise<string[] | null> {
  try {
    const output = await git(
      cwd,
      [
        '--no-optional-locks',
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
        '--ignore-submodules=untracked'
      ],
      { timeout, maxBuffer: 50_000_000 }
    )
    return await mapConcurrently(statusEntries(output), 16, async (entry) => {
      const file = await lstat(join(cwd, entry.slice(3))).catch(() => null)
      return `${entry} ${file?.mtimeMs} ${file?.size}`
    })
  } catch {
    return null
  }
}
