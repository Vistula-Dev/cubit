import { replyError } from '../../../../shared/actionReply'
import type {
  GitHubBranchPublicationStatus,
  GitHubPush,
  GitHubReply
} from '../../../../shared/integrations/github/contracts'

export interface BranchPublicationSnapshot {
  publication: GitHubBranchPublicationStatus | null
  error: string | null
}

export class GitHubBranchPublicationResource {
  private readonly projectId: string
  private readonly workItemId: string
  private snapshot: BranchPublicationSnapshot = { publication: null, error: null }
  private readonly listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setInterval>
  private unsubscribeChanges?: () => void
  private unsubscribePushes?: () => void
  /** The step and result of the push, as last announced. */
  private pushState = ''
  private reading?: Promise<void>
  private outdated = false

  constructor(projectId: string, workItemId: string) {
    this.projectId = projectId
    this.workItemId = workItemId
  }

  readonly getSnapshot = (): BranchPublicationSnapshot => this.snapshot

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) {
      this.refreshWhenVisible()
      this.timer = setInterval(this.refreshWhenVisible, 30000)
      window.addEventListener('focus', this.refreshWhenVisible)
      this.unsubscribeChanges = window.api.integrations.github.onChanged(this.refreshAfterChange)
      this.unsubscribePushes = window.api.integrations.github.onPushesChanged(this.refreshAfterPush)
      document.addEventListener('visibilitychange', this.refreshWhenVisible)
    }
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size) {
        clearInterval(this.timer)
        window.removeEventListener('focus', this.refreshWhenVisible)
        this.unsubscribeChanges?.()
        this.unsubscribePushes?.()
        document.removeEventListener('visibilitychange', this.refreshWhenVisible)
      }
    }
  }

  private readonly refreshWhenVisible = (): void => {
    if (document.visibilityState === 'visible') void this.refresh()
  }

  private readonly refreshAfterChange = (): void => {
    // A read that already started can miss this change.
    this.outdated = Boolean(this.reading)
    this.refreshWhenVisible()
  }

  private readonly refreshAfterPush = (pushes: GitHubPush[]): void => {
    const push = pushes.find(({ workItemId }) => workItemId === this.workItemId)
    const state = `${push?.step}/${push?.receipt?.state}`
    if (state === this.pushState) return
    this.pushState = state
    this.refreshAfterChange()
  }

  private update(snapshot: BranchPublicationSnapshot): void {
    this.snapshot = snapshot
    for (const listener of this.listeners) listener()
  }

  private receive(reply: GitHubReply<'branchStatus'>): void {
    this.update({
      publication: reply.ok
        ? reply.publication
        : {
            ahead: null,
            behind: null,
            acceptedCommit: null,
            latestVersion: null,
            stagedOnly: false,
            changedFiles: null,
            ...this.snapshot.publication,
            state: 'unknown',
            branch: this.snapshot.publication?.branch ?? null,
            localCommit: this.snapshot.publication?.localCommit ?? null,
            remoteCommit: this.snapshot.publication?.remoteCommit ?? null
          },
      error: replyError(reply)
    })
  }

  readonly refresh = (): Promise<void> => {
    this.reading ??= this.read().finally(() => {
      this.reading = undefined
    })
    return this.reading
  }

  private async read(): Promise<void> {
    this.outdated = false
    try {
      const reply = await window.api.integrations.github.request({
        action: 'branchStatus',
        projectId: this.projectId,
        workItemId: this.workItemId
      })
      this.receive(reply)
    } catch {
      this.receive({
        ok: false,
        error: 'Could not check branch publication. Refresh to try again.'
      })
    }
    if (this.outdated) await this.read()
  }
}
