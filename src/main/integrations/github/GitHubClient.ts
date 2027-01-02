import { errorCode } from '../../errorCode.ts'
import { ExpiringCache } from '../../ExpiringCache.ts'
import { z } from 'zod'
import { GitHubError, githubCommandFailure } from './GitHubError.ts'
import { execFile } from 'node:child_process'
import { redactDiagnostic } from '../../diagnostics/redact.ts'
import {
  githubAccountSchema,
  githubMergeMethods,
  type GitHubAccount,
  type GitHubBinding,
  type GitHubMergeOptions
} from '../../../shared/integrations/github/contracts.ts'

export type GitHubCommand = (args: string[], input?: string) => Promise<string>

export function executeGitHub(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'gh',
      args,
      { windowsHide: true, timeout: 30000, maxBuffer: 16_000_000 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout)
          return
        }
        const code = errorCode(error)
        const failure = githubCommandFailure(stderr, !!error.killed)
        if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
          reject(new GitHubError('The answer from GitHub is too large to read.'))
        else if (code === 'ENOENT')
          reject(
            new GitHubError(
              'Install GitHub CLI (gh) from https://cli.github.com/ and restart Cubit.',
              'missing'
            )
          )
        else if (
          String(code) === '4' ||
          /gh auth login|not logged|no accounts|token.*invalid|HTTP 401/i.test(stderr)
        )
          reject(
            new GitHubError(
              'GitHub CLI is not signed in. Run gh auth login --hostname github.com and refresh.',
              'signed-out',
              { failure: failure.sent === 'refused' ? failure : undefined }
            )
          )
        else {
          const detail = redactDiagnostic([stderr.trim(), stdout.trim()].filter(Boolean).join('\n'))
          reject(
            new GitHubError(
              typeof detail === 'string' && detail
                ? `GitHub CLI request failed: ${detail.slice(0, 2000)}`
                : 'GitHub CLI request failed. Check network, repository access, and rate limits, then retry.',
              failure.reason === 'offline' ? 'offline' : 'failed',
              { output: stdout, failure }
            )
          )
        }
      }
    )
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input)
  })
}

export const remoteRepositorySchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  owner: z.object({ login: z.string() }),
  default_branch: z.string(),
  permissions: z.object({ push: z.boolean() }).optional(),
  allow_squash_merge: z.boolean().optional(),
  allow_merge_commit: z.boolean().optional(),
  allow_rebase_merge: z.boolean().optional(),
  allow_auto_merge: z.boolean().optional()
})
export type RemoteRepository = z.infer<typeof remoteRepositorySchema>
export const remotePullRequestSchema = z.object({
  node_id: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string().nullable(),
  html_url: z.url(),
  state: z.enum(['open', 'closed']),
  draft: z.boolean(),
  merged_at: z.string().nullable(),
  // Only the response for a single pull request says whether it can merge.
  mergeable_state: z.string().optional(),
  auto_merge: z.looseObject({}).nullable().optional(),
  head: z.object({
    ref: z.string(),
    sha: z.string(),
    repo: z.object({ id: z.number() }).nullable()
  }),
  base: z.object({ ref: z.string(), repo: z.object({ id: z.number() }) })
})
export type RemotePullRequest = z.infer<typeof remotePullRequestSchema>

export function repositoryPath({ owner, repository }: GitHubBinding): string {
  return `/repos/${owner}/${repository}`
}

const mergeMethodSettings = {
  squash: 'allow_squash_merge',
  merge: 'allow_merge_commit',
  rebase: 'allow_rebase_merge'
} as const

/** How a repository lets its pull requests merge. GitHub omits settings the account may not see. */
export function repositoryMergeOptions(repository: RemoteRepository): GitHubMergeOptions {
  return {
    methods: githubMergeMethods.filter(
      (method) => repository[mergeMethodSettings[method]] !== false
    ),
    autoMergeAllowed: repository.allow_auto_merge === true
  }
}

export function assertWritable({ permissions }: RemoteRepository): void {
  if (permissions?.push === false)
    throw new GitHubError(
      'Your GitHub account cannot push to this repository. Choose another repository or ask its owner for access.'
    )
}

export function assertPullRequest(
  pr: RemotePullRequest,
  binding: GitHubBinding,
  branch: string
): void {
  if (
    pr.head.repo?.id !== binding.repositoryId ||
    pr.base.repo.id !== binding.repositoryId ||
    pr.head.ref !== branch
  )
    throw new GitHubError(
      'The pull request does not belong to this Work Item’s repository and branch.'
    )
}

/** How long views that refresh by themselves reuse the account and repository details. */
const recentMilliseconds = 30_000

export class GitHubClient {
  private readonly execute: GitHubCommand
  private readonly accounts = new ExpiringCache<GitHubAccount>(recentMilliseconds)
  private readonly repositories = new ExpiringCache<RemoteRepository>(recentMilliseconds)

  constructor(execute: GitHubCommand = executeGitHub) {
    this.execute = execute
  }

  async status(): Promise<{
    cliStatus: 'missing' | 'signed-out' | 'connected'
    account: GitHubAccount | null
  }> {
    try {
      await this.execute(['--version'])
      await this.execute(['auth', 'status', '--hostname', 'github.com']).catch((error: unknown) => {
        // An inactive account can be invalid while the active account still works.
        if (!(error instanceof GitHubError) || error.kind !== 'signed-out') throw error
      })
      return { cliStatus: 'connected', account: await this.account() }
    } catch (error) {
      if (error instanceof GitHubError && (error.kind === 'missing' || error.kind === 'signed-out'))
        return { cliStatus: error.kind, account: null }
      throw error
    }
  }

  /** The account that is signed in now. */
  account(): Promise<GitHubAccount> {
    this.accounts.delete('')
    return this.recentAccount()
  }

  /** The account that was signed in moments ago, for reads that a changed account does not harm. */
  recentAccount(): Promise<GitHubAccount> {
    return this.accounts.get('', () => this.readAccount())
  }

  /** The details of a repository as they were moments ago. `read` replaces how they are requested. */
  repository(
    path: string,
    read = () => this.api(path, remoteRepositorySchema)
  ): Promise<RemoteRepository> {
    return this.repositories.get(path, read)
  }

  /** Makes the next reads ask GitHub again, before an action that relies on them. */
  forget(): void {
    this.accounts.clear()
    this.repositories.clear()
  }

  private async readAccount(): Promise<GitHubAccount> {
    const user = await this.api(
      '/user',
      z.object({ id: z.number().int().positive(), login: z.string(), avatar_url: z.url() })
    )
    return githubAccountSchema.parse({ id: user.id, login: user.login, avatarUrl: user.avatar_url })
  }

  async branches(owner: string, repository: string): Promise<string[]> {
    const branches = await this.paginate(
      `/repos/${owner}/${repository}/branches?per_page=100`,
      z.object({ name: z.string().min(1) })
    )
    return [...new Set(branches.map(({ name }) => name))]
  }

  async paginate<T>(path: string, schema: z.ZodType<T>): Promise<T[]> {
    const output = await this.execute([
      'api',
      '--hostname',
      'github.com',
      '--method',
      'GET',
      path,
      '--paginate',
      '--slurp'
    ])
    return this.parse(output, z.array(z.array(schema))).flat()
  }

  async api<T>(
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
    method = body === undefined ? 'GET' : 'POST'
  ): Promise<T> {
    const args = ['api', '--hostname', 'github.com', '--method', method, path]
    if (body !== undefined) args.push('--input', '-')
    const output = await this.execute(args, body === undefined ? undefined : JSON.stringify(body))
    return this.parse(output, schema)
  }

  /** Reads a resource that is plain text, such as the log of a job. */
  async text(path: string): Promise<string> {
    const args = ['api', '--hostname', 'github.com', '--method', 'GET', path]
    try {
      // Newer versions of GitHub CLI refuse to print the colors in a log without this.
      return await this.execute([...args, '--allow-escape-sequences'])
    } catch (error) {
      if (!(error instanceof GitHubError) || !/unknown flag/i.test(error.message)) throw error
      return this.execute(args)
    }
  }

  /** Runs a GraphQL query and accepts a partial answer, which GitHub CLI reports as a failure. */
  async query<T>(schema: z.ZodType<T>, body: unknown): Promise<T> {
    try {
      return await this.api('graphql', schema, body)
    } catch (error) {
      if (!(error instanceof GitHubError) || !error.output) throw error
      try {
        return this.parse(error.output, schema)
      } catch {
        throw error
      }
    }
  }

  private parse<T>(output: string, schema: z.ZodType<T>): T {
    try {
      return schema.parse(JSON.parse(output))
    } catch (cause) {
      throw new GitHubError(
        'GitHub CLI returned an unexpected response. Refresh and retry.',
        'failed',
        { cause, failure: { reason: 'unreadable', sent: 'unknown' } }
      )
    }
  }
}
