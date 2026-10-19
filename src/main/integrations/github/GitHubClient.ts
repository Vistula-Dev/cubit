import { z } from 'zod'
import { GitHubError } from './GitHubError.ts'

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

export class GitHubClient {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async api<T>(path: string, token: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    return this.send(`https://api.github.com${path}`, schema, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Cubit',
        'Content-Type': 'application/json'
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
  }

  async oauth<T>(
    endpoint: 'device/code' | 'oauth/access_token',
    fields: Record<string, string>,
    schema: z.ZodType<T>
  ): Promise<T> {
    return this.send(`https://github.com/login/${endpoint}`, schema, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString()
    })
  }

  private async send<T>(url: string, schema: z.ZodType<T>, init: RequestInit): Promise<T> {
    try {
      const response = await this.fetcher(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(20000)
      })
      if (!response.ok) {
        const message =
          response.status === 401
            ? 'GitHub sign-in expired or was revoked. Reconnect in Settings → Integrations.'
            : response.status === 403
              ? 'GitHub denied access. Check app permissions, organization approval, and rate limits.'
              : response.status === 404
                ? 'GitHub resource is unavailable. Check the repository and the app installation’s access.'
                : response.status === 422
                  ? 'GitHub rejected the request. Check the branch, target, and whether a pull request already exists.'
                  : `GitHub request failed (${response.status}). Retry later.`
        throw new GitHubError(message)
      }
      const parsed = schema.safeParse(await response.json())
      if (!parsed.success)
        throw new GitHubError('GitHub returned an unexpected response. Retry later.')
      return parsed.data
    } catch (error) {
      if (error instanceof GitHubError) throw error
      throw new GitHubError('Could not reach GitHub. Check your connection and retry.')
    }
  }
}
