import type { Dirent } from 'node:fs'
import { lstat, readdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { ConversationRecord } from '../../shared/conversations.ts'
import type { Project, WorkItemData } from '../../shared/projects.ts'
import {
  worktreeRequestSchema,
  type Worktree,
  type WorktreeProtection,
  type WorktreeReply,
  type WorktreeRequest
} from '../../shared/worktrees.ts'
import { answerRequest } from '../answerRequest.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'
import { temporaryWorktreePrefix } from '../conversations/turnBranch.ts'
import { errorCode } from '../errorCode.ts'
import { mapConcurrently } from '../mapConcurrently.ts'
import type { PersistedAppState, PersistenceService } from '../persistence/PersistenceService.ts'
import { SavedState } from '../persistence/SavedState.ts'
import { resolveRepository } from '../projects/projectRepository.ts'
import { git } from '../repository/git.ts'
import { realLocation } from '../repository/isInsideWorkspace.ts'
import { hasUncommittedChanges } from '../repository/workspaceChanges.ts'
import type { TerminalService } from '../terminal/TerminalService.ts'
import { workspaceFolder } from './WorkItemWorkspaces.ts'

const concurrency = 6

type Terminals = Pick<TerminalService, 'usageInside'>
type Conversations = Pick<ConversationService, 'hasActiveTurn' | 'hasActiveWorkItemTurn'>

/** A worktree as the three sources name it, before anything in it is read. */
interface FoundWorktree {
  path: string
  projectId: string | null
  workItemId: string | null
  /** The Work Item that records this folder as its Workspace. */
  record?: WorkItemData
  /** What Git has checked out there, which is absent if Git does not list the folder. */
  git?: GitWorktree
  /** The Projects of a worktree made for one Turn, any of which may be using it. */
  temporaryFor: string[]
  /** A source that should describe this folder could not be read. */
  unreadable: boolean
}

interface GitWorktree {
  path: string
  branch: string | null
}

type FolderPresence = 'present' | 'missing' | 'unreadable'

/** Equal for two spellings of one folder, which Windows allows to differ in case. */
function pathKey(path: string): string {
  const location = realLocation(path)
  return process.platform === 'win32' ? location.toLowerCase() : location
}

async function listGitWorktrees(repository: string): Promise<GitWorktree[]> {
  const output = await git(repository, ['worktree', 'list', '--porcelain', '-z'])
  const worktrees: GitWorktree[] = []
  for (const line of output.split('\0')) {
    if (line.startsWith('worktree '))
      worktrees.push({ path: line.slice('worktree '.length), branch: null })
    else if (line.startsWith('branch '))
      worktrees.at(-1)!.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '')
  }
  return worktrees
}

function isTemporaryWorktree(path: string): boolean {
  return (
    basename(path).startsWith(temporaryWorktreePrefix) &&
    pathKey(dirname(path)) === pathKey(tmpdir())
  )
}

async function folderPresence(path: string): Promise<FolderPresence> {
  try {
    return (await stat(path)).isDirectory() ? 'present' : 'unreadable'
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? 'missing' : 'unreadable'
  }
}

/** Fails unless Git reads the folder as a worktree of its own, and not as part of one around it. */
async function hasUnsavedFiles(path: string): Promise<boolean> {
  const topLevel = await git(path, ['rev-parse', '--show-toplevel'])
  if (pathKey(topLevel.trim()) !== pathKey(path)) throw new Error('Not a worktree root.')
  return hasUncommittedChanges(path, 'none')
}

/** The subfolders of a folder, without links. Null if it cannot be read. */
async function subfolders(path: string): Promise<string[] | null> {
  let entries: Dirent[]
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? [] : null
  }
  return entries.filter((entry) => entry.isDirectory()).map(({ name }) => join(path, name))
}

/** The size of everything in a folder. Links count as themselves and are not followed. */
async function folderSize(path: string): Promise<number> {
  let total = 0
  const pending = [path]
  while (pending.length) {
    const folder = pending.pop()!
    const entries = await readdir(folder, { withFileTypes: true })
    const sizes = await mapConcurrently(entries, concurrency, async (entry) => {
      const child = join(folder, entry.name)
      if (entry.isDirectory()) {
        pending.push(child)
        return 0
      }
      try {
        return (await lstat(child)).size
      } catch (error) {
        // Removed while the folder was measured.
        if (errorCode(error) === 'ENOENT') return 0
        throw error
      }
    })
    for (const size of sizes) total += size
  }
  return total
}

/** The latest of the Turns, the commits and the terminals of a worktree. */
function latest(times: (string | null | undefined)[]): string | null {
  let result: number | null = null
  for (const time of times) {
    if (!time) continue
    const value = Date.parse(time)
    if (result === null || value > result) result = value
  }
  return result === null ? null : new Date(result).toISOString()
}

function lastTurn(conversations: ConversationRecord[], workItemId: string): string | null {
  return latest(
    conversations
      .filter((conversation) => conversation.workItemId === workItemId)
      .flatMap(({ turns, earlierAttempts }) => [
        ...turns,
        ...earlierAttempts.flatMap((attempt) => attempt.turns)
      ])
      .map(({ updatedAt }) => updatedAt)
  )
}

/**
 * The worktrees that Cubit made, joined from the Work Items, Git and the data folder. It only reads:
 * it removes, repairs and prunes nothing.
 */
export class WorktreeInventory {
  private readonly persistence: PersistenceService
  private readonly store: SavedState
  private readonly terminals: Terminals
  private readonly conversations: Conversations
  /** Folders are measured one after another. */
  private measuring: Promise<unknown> = Promise.resolve()

  constructor(persistence: PersistenceService, terminals: Terminals, conversations: Conversations) {
    this.persistence = persistence
    this.store = new SavedState(persistence)
    this.terminals = terminals
    this.conversations = conversations
  }

  request<Request extends WorktreeRequest>(
    input: Request
  ): Promise<WorktreeReply<Request['action']>>
  request(input: unknown): Promise<WorktreeReply>
  async request(input: unknown): Promise<WorktreeReply> {
    return answerRequest(
      worktreeRequestSchema,
      input,
      { invalid: 'Invalid worktree request.', failed: 'Worktrees could not be read.' },
      async (request): Promise<WorktreeReply> =>
        request.action === 'list'
          ? { ok: true, worktrees: await this.list() }
          : { ok: true, sizeBytes: await this.size(request.path) }
    )
  }

  async list(): Promise<Worktree[]> {
    const state = await this.store.state()
    const found = await this.find(state)
    return mapConcurrently([...found.values()], concurrency, (worktree) =>
      this.describe(worktree, state.conversations)
    )
  }

  /** One worktree as it is now. Ask again right before acting on it, because a list gets old. */
  async one(path: string): Promise<Worktree | null> {
    const state = await this.store.state()
    const worktree = (await this.find(state)).get(pathKey(path))
    return worktree ? this.describe(worktree, state.conversations) : null
  }

  /** The size of a listed worktree in bytes, or null if it cannot be measured. */
  size(path: string): Promise<number | null> {
    const measured = this.measuring.then(async () => {
      const worktree = (await this.find(await this.store.state())).get(pathKey(path))
      return worktree ? folderSize(worktree.path).catch(() => null) : null
    })
    this.measuring = measured.catch(() => undefined)
    return measured
  }

  /** Every worktree of the three sources by its folder, so that each one appears once. */
  private async find({
    projects,
    workItems
  }: PersistedAppState): Promise<Map<string, FoundWorktree>> {
    const found = new Map<string, FoundWorktree>()
    const add = (path: string, details: Partial<FoundWorktree>): void => {
      const key = pathKey(path)
      const current = found.get(key)
      // The first source to name a folder describes it. Later ones only add what Git knows.
      if (current) {
        current.git ??= details.git
        current.temporaryFor.push(...(details.temporaryFor ?? []))
      } else
        found.set(key, {
          path: realLocation(path),
          projectId: null,
          workItemId: null,
          temporaryFor: [],
          unreadable: false,
          ...details
        })
    }

    for (const record of workItems) {
      if (!record.workspace) continue
      add(workspaceFolder(this.persistence, record.id, record.workspace.branch), {
        projectId: record.projectId,
        workItemId: record.id,
        record
      })
    }
    await this.addGitWorktrees(projects, workItems, found, add)
    await this.addFolders(workItems, found, add)
    return found
  }

  private async addGitWorktrees(
    projects: Project[],
    workItems: WorkItemData[],
    found: Map<string, FoundWorktree>,
    add: (path: string, details: Partial<FoundWorktree>) => void
  ): Promise<void> {
    const rootKey = pathKey(this.persistence.workspaceRoot)
    const repositories = await mapConcurrently(projects, concurrency, async (project) => {
      try {
        const checkout = await resolveRepository(project.repositoryLocation)
        return { project, checkout, worktrees: await listGitWorktrees(checkout) }
      } catch {
        return { project, checkout: project.repositoryLocation, worktrees: null }
      }
    })
    // The first worktree that Git lists is the main checkout.
    const checkouts = new Set(
      repositories.flatMap(({ checkout, worktrees }) =>
        [checkout, ...(worktrees?.slice(0, 1).map(({ path }) => path) ?? [])].map(pathKey)
      )
    )
    for (const { project, worktrees } of repositories) {
      if (!worktrees) {
        for (const worktree of found.values())
          if (worktree.projectId === project.id) worktree.unreadable = true
        continue
      }
      for (const listed of worktrees) {
        const key = pathKey(listed.path)
        if (checkouts.has(key)) continue
        const temporary = isTemporaryWorktree(listed.path)
        const inDataFolder = pathKey(dirname(dirname(listed.path))) === rootKey
        if (!found.has(key) && !temporary && !inDataFolder) continue
        const owner = inDataFolder ? this.workItemOfFolder(listed.path, workItems) : undefined
        add(listed.path, {
          git: listed,
          projectId: project.id,
          workItemId: owner?.id ?? null,
          temporaryFor: temporary ? [project.id] : []
        })
      }
    }
  }

  private async addFolders(
    workItems: WorkItemData[],
    found: Map<string, FoundWorktree>,
    add: (path: string, details: Partial<FoundWorktree>) => void
  ): Promise<void> {
    const root = this.persistence.workspaceRoot
    const itemFolders = await subfolders(root)
    if (!itemFolders) {
      for (const worktree of found.values()) worktree.unreadable = true
      return
    }
    for (const itemFolder of itemFolders) {
      const folders = await subfolders(itemFolder)
      const owner = this.workItemOfFolder(join(itemFolder, '_'), workItems)
      const details = { projectId: owner?.projectId ?? null, workItemId: owner?.id ?? null }
      // What is in a folder that cannot be listed stays visible as the folder itself.
      if (!folders) add(itemFolder, { ...details, unreadable: true })
      else for (const folder of folders) add(folder, details)
    }
  }

  /** The Work Item whose folder in the data folder contains this one. */
  private workItemOfFolder(path: string, workItems: WorkItemData[]): WorkItemData | undefined {
    const name = basename(dirname(path)).toLowerCase()
    return workItems.find(({ id }) => id.toLowerCase() === name)
  }

  private async describe(
    worktree: FoundWorktree,
    conversations: ConversationRecord[]
  ): Promise<Worktree> {
    const { path, projectId, workItemId, record } = worktree
    const protections = new Set<WorktreeProtection>()
    if (worktree.unreadable) protections.add('unknown')
    const check = async <Result>(read: () => Result | Promise<Result>): Promise<Result | null> => {
      try {
        return await read()
      } catch {
        protections.add('unknown')
        return null
      }
    }

    const presence = await folderPresence(path)
    let readable = presence !== 'unreadable'
    let committedAt: string | null = null
    if (presence === 'unreadable') protections.add('unknown')
    if (presence === 'present') {
      const changed = await check(() => hasUnsavedFiles(path))
      readable = changed !== null
      if (changed) protections.add('uncommittedFiles')
      const base = record?.workspace?.baseCommit
      // Without the base commit, commits made there cannot be told from those it started with.
      if (readable && base)
        committedAt = await check(async () =>
          (await git(path, ['log', '-1', '--format=%cI', `${base}..HEAD`])).trim()
        )
    }

    const terminal = await check(() => this.terminals.usageInside(path))
    if (terminal?.open) protections.add('openTerminal')
    const working = await check(() => {
      if (workItemId) return this.conversations.hasActiveWorkItemTurn(workItemId)
      // Which Turn owns a temporary worktree is unknown, so any of its Project may.
      return worktree.temporaryFor.some((id) => this.conversations.hasActiveTurn(id))
    })
    if (working) protections.add('workingAgent')

    return {
      path,
      projectId,
      workItemId,
      branch: worktree.git ? worktree.git.branch : (record?.workspace?.branch ?? null),
      state:
        presence === 'missing'
          ? 'missing'
          : !record && presence === 'present'
            ? 'unrecorded'
            : readable
              ? 'ready'
              : 'unavailable',
      sizeBytes: null,
      lastUsedAt: latest([
        workItemId ? lastTurn(conversations, workItemId) : null,
        committedAt,
        terminal?.lastOpenedAt
      ]),
      protections: [...protections]
    }
  }
}
