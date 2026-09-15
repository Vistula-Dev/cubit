import { execFile } from 'node:child_process'
import { access, realpath, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { promisify } from 'node:util'
import {
  projectReplySchema,
  projectRequestSchema,
  type ProjectData,
  type ProjectReply
} from '../../shared/projects.ts'
import { PersistenceService } from '../persistence/PersistenceService.ts'

const executeFile = promisify(execFile)

type RepositoryResult = { ok: true; path: string } | { ok: false; error: string }

export class ProjectService {
  private readonly persistence: PersistenceService

  constructor(persistence: PersistenceService) {
    this.persistence = persistence
  }

  async request(input: unknown): Promise<ProjectReply> {
    const request = projectRequestSchema.safeParse(input)
    if (!request.success)
      return projectReplySchema.parse({ ok: false, error: 'Invalid Project request.' })

    const repository = await resolveRepository(request.data.repositoryLocation)
    if (!repository.ok) return projectReplySchema.parse(repository)

    const project: ProjectData = {
      id: randomUUID(),
      name: request.data.name,
      description: request.data.description,
      color: request.data.color,
      repositoryLocation: repository.path
    }
    const saved = await this.persistence.update((state) => ({
      ok: true,
      value: {
        projects: [...state.projects, project],
        workItems: state.workItems,
        conversations: state.conversations
      }
    }))
    return saved.ok
      ? projectReplySchema.parse({ ok: true, project })
      : projectReplySchema.parse({ ok: false, error: saved.error.message })
  }

  async executionDirectory(projectId: string): Promise<string> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const project = state.value.projects.find(({ id }) => id === projectId)
    if (!project) throw new Error('Project was not found.')
    const repository = await resolveRepository(project.repositoryLocation)
    if (!repository.ok) throw new Error(repository.error)
    return repository.path
  }
}

async function resolveRepository(location: string): Promise<RepositoryResult> {
  try {
    if (!(await stat(location)).isDirectory())
      return { ok: false, error: 'Repository location is not a directory.' }
  } catch (error) {
    return {
      ok: false,
      error:
        isErrorWithCode(error) && error.code === 'ENOENT'
          ? 'Repository directory does not exist.'
          : 'Repository directory could not be accessed. Check its permissions.'
    }
  }

  let output: string
  try {
    const { stdout } = await executeFile(
      'git',
      ['-C', location, 'rev-parse', '--is-inside-work-tree', '--show-toplevel'],
      { windowsHide: true }
    )
    output = stdout
  } catch (error) {
    const diagnostic = gitDiagnostic(error)
    if (diagnostic) return { ok: false, error: diagnostic }
    return repositoryFailure(location)
  }

  const [insideWorkTree, topLevel] = output.trim().split(/\r?\n/)
  if (insideWorkTree !== 'true' || !topLevel) return repositoryFailure(location)
  try {
    return { ok: true, path: await realpath(topLevel) }
  } catch {
    return {
      ok: false,
      error: 'The repository checkout could not be resolved to a canonical directory.'
    }
  }
}

async function repositoryFailure(location: string): Promise<RepositoryResult> {
  const hasGitMetadata = await access(join(location, '.git')).then(
    () => true,
    () => false
  )
  return {
    ok: false,
    error: hasGitMetadata
      ? 'The selected directory is not a valid Git repository with a working tree.'
      : 'The selected directory is not a Git repository.'
  }
}

function gitDiagnostic(error: unknown): string | null {
  if (isErrorWithCode(error) && error.code === 'ENOENT')
    return 'Git is unavailable. Install Git and ensure it is on PATH.'
  const stderr =
    typeof error === 'object' &&
    error !== null &&
    'stderr' in error &&
    (typeof error.stderr === 'string' || Buffer.isBuffer(error.stderr))
      ? String(error.stderr)
      : ''
  if (/dubious ownership|safe\.directory/i.test(stderr))
    return 'Git blocked this repository as unsafe. Add it to Git safe.directory and try again.'
  if (/permission denied|access is denied/i.test(stderr))
    return 'Git could not access this repository. Check its permissions.'
  return null
}

function isErrorWithCode(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === 'object' && error !== null && 'code' in error
}
