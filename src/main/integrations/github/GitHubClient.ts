import { errorCode } from '../../errorCode.ts'
import { z } from 'zod'
import { GitHubError } from './GitHubError.ts'
import { execFile } from 'node:child_process'
import { redactDiagnostic } from '../../diagnostics/redact.ts'
import {
  githubAccountSchema,
  type GitHubAccount,
  type GitHubBinding
} from '../../../shared/integrations/github/contracts.ts'

export type GitHubCommand = (args: string[], input?: string) => Promise<string>

export function executeGitHub(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'gh',
      args,
      { windowsHide: true, timeout: 30000, maxBuffer: 4_000_000 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout)
          return
        }
        const code = errorCode(error)
        if (code === 'ENOENT')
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
              'signed-out'
            )
          )
        else {
          const detail = redactDiagnostic([stderr.trim(), stdout.trim()].filter(Boolean).join('\n'))
          reject(
            new GitHubError(
              typeof detail === 'string' && detail
                ? `GitHub CLI request failed: ${detail.slice(0, 2000)}`
                : 'GitHub CLI request failed. Check network, repository access, and rate limits, then retry.',
              error.killed || /error connecting to|no such host|dial tcp/i.test(stderr)
                ? 'offline'
                : 'failed'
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
  permissions: z.object({ push: z.boolean() }).optional()
})
export const remotePullRequestSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string().nullable(),
  html_url: z.url(),
  state: z.enum(['open', 'closed']),
  draft: z.boolean(),
  merged_at: z.string().nullable(),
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

export function assertWritable({ permissions }: z.infer<typeof remoteRepositorySchema>): void {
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

export class GitHubClient {
  private readonly execute: GitHubCommand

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

  async account(): Promise<GitHubAccount> {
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

  private parse<T>(output: string, schema: z.ZodType<T>): T {
    try {
      const parsed = schema.safeParse(JSON.parse(output))
      if (!parsed.success)
        throw new GitHubError('GitHub returned an unexpected response. Retry later.')
      return parsed.data
    } catch (error) {
      if (error instanceof GitHubError) throw error
      throw new GitHubError(
        'GitHub CLI returned an unexpected response. Refresh and retry.',
        'failed',
        { cause: error }
      )
    }
  }
}
