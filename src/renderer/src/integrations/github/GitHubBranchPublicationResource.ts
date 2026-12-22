import type {
  GitHubBranchPublicationStatus,
  GitHubReply
} from '../../../../shared/integrations/github/contracts'

export interface BranchPublicationSnapshot {
  publication: GitHubBranchPublicationStatus | null
  error: string | null
  busy: boolean
}

export class GitHubBranchPublicationResource {
  private readonly projectId: string
  private readonly workItemId: string
  private snapshot: BranchPublicationSnapshot = { publication: null, error: null, busy: false }
  private readonly listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setInterval>
  private unsubscribeChanges?: () => void
  private reading?: Promise<void>
  private generation = 0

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
      this.unsubscribeChanges = window.api.integrations.github.onChanged(this.refreshWhenVisible)
      document.addEventListener('visibilitychange', this.refreshWhenVisible)
    }
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size) {
        clearInterval(this.timer)
        window.removeEventListener('focus', this.refreshWhenVisible)
        this.unsubscribeChanges?.()
        document.removeEventListener('visibilitychange', this.refreshWhenVisible)
      }
    }
  }

  private readonly refreshWhenVisible = (): void => {
    if (document.visibilityState === 'visible') void this.refresh()
  }

  private update(snapshot: BranchPublicationSnapshot): void {
    this.snapshot = snapshot
    for (const listener of this.listeners) listener()
  }

  private receive(reply: GitHubReply<'branchStatus' | 'publishBranch'>): void {
    this.update({
      publication: reply.publication ?? {
        state: 'unknown',
        branch: this.snapshot.publication?.branch ?? null,
        localCommit: this.snapshot.publication?.localCommit ?? null,
        remoteCommit: this.snapshot.publication?.remoteCommit ?? null
      },
      error: reply.ok ? null : reply.error,
      busy: this.snapshot.busy
    })
  }

  readonly refresh = (): Promise<void> => {
    this.reading ??= this.read().finally(() => {
      this.reading = undefined
    })
    return this.reading
  }

  private async read(): Promise<void> {
    const generation = this.generation
    try {
      const reply = await window.api.integrations.github.request({
        action: 'branchStatus',
        projectId: this.projectId,
        workItemId: this.workItemId
      })
      if (generation === this.generation) this.receive(reply)
    } catch {
      if (generation === this.generation)
        this.receive({
          ok: false,
          error: 'Could not check branch publication. Refresh to try again.'
        })
    }
  }

  readonly publish = async (): Promise<void> => {
    const publication = this.snapshot.publication
    if (
      this.snapshot.busy ||
      !publication?.branch ||
      !['unpublished', 'failed'].includes(publication.state)
    )
      return
    this.generation++
    this.update({
      publication: { ...publication, state: 'publishing', error: undefined },
      error: null,
      busy: true
    })
    try {
      const reply = await window.api.integrations.github.request({
        action: 'publishBranch',
        projectId: this.projectId,
        workItemId: this.workItemId
      })
      this.generation++
      this.receive(reply)
    } catch {
      this.generation++
      this.receive({
        ok: false,
        error:
          'Could not confirm whether the branch was published. Refresh its status before retrying.'
      })
    } finally {
      this.update({ ...this.snapshot, busy: false })
      await this.reading
      await this.refresh()
    }
  }
}
