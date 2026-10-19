import { z } from 'zod'
import { GitHubClient } from './GitHubClient.ts'
import { GitHubStore } from './GitHubStore.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubReply } from '../../../shared/integrations/github/contracts.ts'

interface PendingSignIn {
  clientId: string
  deviceCode: string
  userCode: string
  expiresAt: number
  interval: number
  nextPollAt: number
}
const tokenReplySchema = z.object({
  access_token: z.string().optional(),
  expires_in: z.number().positive().optional(),
  error: z.string().optional()
})

export class GitHubAuth {
  private pending: PendingSignIn | null = null
  private generation = 0
  constructor(
    private readonly store: GitHubStore,
    private readonly client: GitHubClient,
    private readonly clientId: string = process.env.CUBIT_GITHUB_CLIENT_ID ?? ''
  ) {}

  async status(): Promise<
    Required<
      Pick<Extract<GitHubReply, { ok: true }>, 'account' | 'expiresAt' | 'configured' | 'device'>
    >
  > {
    const state = await this.store.read()
    return {
      account: state.account,
      expiresAt: state.expiresAt,
      configured: Boolean(this.clientId),
      device: this.device()
    }
  }

  private device(): { userCode: string; expiresAt: number; interval: number } | null {
    if (!this.pending || this.pending.expiresAt <= Date.now()) return null
    return {
      userCode: this.pending.userCode,
      expiresAt: this.pending.expiresAt,
      interval: this.pending.interval
    }
  }

  async start(): Promise<void> {
    const clientId = this.clientId
    if (!/^[a-zA-Z0-9_.-]{1,200}$/.test(clientId))
      throw new GitHubError(
        'GitHub connection is unavailable in this build. Contact the Cubit administrator.'
      )
    this.store.assertSecure()
    const generation = ++this.generation
    this.pending = null
    const reply = await this.client.oauth(
      'device/code',
      { client_id: clientId },
      z.union([
        z.object({
          device_code: z.string(),
          user_code: z.string(),
          expires_in: z.number().positive(),
          interval: z.number().positive()
        }),
        z.object({ error: z.string() })
      ])
    )
    if (generation !== this.generation) return
    if ('error' in reply)
      throw new GitHubError(
        reply.error === 'device_flow_disabled'
          ? 'GitHub sign-in is unavailable. Contact the Cubit administrator.'
          : 'GitHub could not start sign-in. Try again or contact the Cubit administrator.'
      )
    this.pending = {
      clientId,
      deviceCode: reply.device_code,
      userCode: reply.user_code,
      expiresAt: Date.now() + reply.expires_in * 1000,
      interval: reply.interval * 1000,
      nextPollAt: Date.now() + reply.interval * 1000
    }
    await this.store.update((state) => ({ ...state, clientId }))
  }

  async poll(): Promise<void> {
    const pending = this.pending
    if (!pending) return
    if (pending.expiresAt <= Date.now()) {
      this.pending = null
      throw new GitHubError('GitHub sign-in timed out. Start sign-in again.')
    }
    if (pending.nextPollAt > Date.now()) return
    pending.nextPollAt = Date.now() + pending.interval
    const reply = await this.client.oauth(
      'oauth/access_token',
      {
        client_id: pending.clientId,
        device_code: pending.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      },
      tokenReplySchema
    )
    if (this.pending !== pending) return
    if (reply.error === 'authorization_pending') return
    if (reply.error === 'slow_down') {
      pending.interval += 5000
      pending.nextPollAt = Date.now() + pending.interval
      return
    }
    if (reply.error || !reply.access_token) {
      this.pending = null
      throw new GitHubError('GitHub sign-in was denied or expired. Start sign-in again.')
    }
    const user = await this.client.api(
      '/user',
      reply.access_token,
      z.object({ id: z.number().int().positive(), login: z.string(), avatar_url: z.url() })
    )
    if (this.pending !== pending) return
    const credential = this.store.encrypt(reply.access_token)
    // shortcut: expired sessions reconnect; add a trusted refresh service when uninterrupted sessions are needed.
    await this.store.update((state) =>
      this.pending !== pending
        ? state
        : {
            ...state,
            credential,
            expiresAt: reply.expires_in ? Date.now() + reply.expires_in * 1000 : null,
            account: { id: user.id, login: user.login, avatarUrl: user.avatar_url }
          }
    )
    if (this.pending === pending) this.pending = null
  }

  async signOut(): Promise<void> {
    ++this.generation
    this.pending = null
    await this.store.update((state) => ({
      ...state,
      credential: null,
      expiresAt: null,
      account: null
    }))
  }
}
