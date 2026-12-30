import type { ActiveWork } from '../../../shared/activeWork.ts'
import type {
  GitHubApproval,
  GitHubPush,
  GitHubPushStep
} from '../../../shared/integrations/github/contracts.ts'
import type { OperationPush, OperationReceipt } from '../../../shared/operationReceipt.ts'
import { createWorkItemTimelineEntry } from '../../../shared/workItems/workItemTimeline.ts'
import type {
  OperationCheck,
  OperationReceipts,
  OperationResult
} from '../../operations/OperationReceipts.ts'
import type { PersistenceService } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import { reportUnexpectedError, userMessage } from '../../UserFacingError.ts'
import { trackWorkItemOperation } from '../../workItems/workItemCommands.ts'
import type { GitHubClient } from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubStore } from './GitHubStore.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'
import type { ItemRequest } from './PullRequestLinks.ts'

export interface BranchPush extends ItemRequest {
  /** The exact commit and the connection to push it to. */
  approval: GitHubApproval
  /** Publishes the branch without a click, and leaves a branch that already exists as it is. */
  createsBranch: boolean
}

type PushReceipt = OperationReceipt & { push: OperationPush }

/** Null when the branch existed already and nothing had to be pushed. */
type PushResult = OperationReceipt | null

interface RunningPush {
  push: BranchPush
  step: GitHubPushStep
  startedAt: string
  result: Promise<PushResult>
  /** The newest version that was requested meanwhile. */
  next?: { push: BranchPush; result: PromiseWithResolvers<PushResult> }
}

interface BranchPushesOptions {
  workspace: GitHubWorkspace
  /** Refuses a push that the user approved if the approval no longer holds. */
  validate: (push: BranchPush) => Promise<void>
  /** Receives every push after each step and result. */
  changed: (pushes: GitHubPush[]) => void
  /** Runs when a push starts or ends. */
  activeWorkChanged: () => void
  /** Runs when a push ended, whatever its result. */
  ended: () => void
}

function isPushReceipt(receipt: OperationReceipt): receipt is PushReceipt {
  return receipt.kind === 'push' && receipt.push !== undefined
}

const branchExists = 'This branch already exists on GitHub and was not changed.'

/** Whether the approval no longer holds, so that trying the same push again cannot succeed. */
function isRefusal(error: unknown): boolean {
  return error instanceof GitHubError && error.kind === 'failed' && error.failure.reason === 'other'
}

function isOpen({ state }: OperationReceipt): boolean {
  return state === 'saved' || state === 'failed' || state === 'unknown'
}

function pushedResult({ destination, push }: PushReceipt): OperationResult & OperationCheck {
  const branch = push.branch.split('/').map(encodeURIComponent).join('/')
  return {
    state: 'confirmed',
    outcome: 'found',
    remote: {
      label: push.commit.slice(0, 7),
      url: `https://github.com/${destination}/tree/${branch}`
    }
  }
}

/** Performs every push of a Work Item branch, and keeps its step and result for all windows. */
export class BranchPushes {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly projects: ProjectService
  private readonly receipts: OperationReceipts
  private readonly options: BranchPushesOptions
  private readonly saved: SavedState
  /** By Work Item. */
  private readonly running = new Map<string, RunningPush>()

  constructor(
    store: GitHubStore,
    client: GitHubClient,
    connection: GitHubConnection,
    projects: ProjectService,
    persistence: PersistenceService,
    receipts: OperationReceipts,
    options: BranchPushesOptions
  ) {
    this.store = store
    this.client = client
    this.connection = connection
    this.projects = projects
    this.receipts = receipts
    this.options = options
    this.saved = new SavedState(persistence)
    receipts.registerOwner('push', {
      check: (receipt) => this.check(receipt),
      retry: (receipt) => this.repeat(receipt)
    })
    receipts.subscribe(() => this.announce())
  }

  /**
   * Pushes one commit. The same commit joins a running push. Another one waits for it, and
   * everyone who waits gets the result of the newest, which includes the earlier commits.
   */
  push(push: BranchPush): Promise<PushResult> {
    const running = this.running.get(push.workItemId)
    if (!running) return this.start(push)
    if (running.push.approval.headCommit === push.approval.headCommit) return running.result
    running.next ??= { push, result: Promise.withResolvers() }
    running.next.push = push
    return running.next.result.promise
  }

  /** Repeats the last push of a Work Item after reading from GitHub whether it is needed. */
  async retry({ workItemId }: ItemRequest): Promise<PushResult> {
    const receipt = await this.latest(workItemId)
    if (!receipt) throw new GitHubError('This push is no longer recorded.')
    return this.push(await this.recorded(receipt))
  }

  isRunning(workItemId: string): boolean {
    return this.running.has(workItemId)
  }

  /** The running or last push of every Work Item. */
  async snapshot(): Promise<GitHubPush[]> {
    const pushes = new Map<string, GitHubPush>()
    for (const receipt of await this.connected()) {
      const { projectId, workItemId } = receipt
      if (workItemId) pushes.set(workItemId, { projectId, workItemId, step: null, receipt })
    }
    for (const [workItemId, { push, step }] of this.running)
      pushes.set(workItemId, {
        projectId: push.projectId,
        workItemId,
        step,
        receipt: pushes.get(workItemId)?.receipt ?? null
      })
    return [...pushes.values()]
  }

  /** The last push of a Work Item. */
  async latest(workItemId: string): Promise<PushReceipt | undefined> {
    return (await this.connected(workItemId)).at(-1)
  }

  /** The saved pushes, without those to a repository that their Project has replaced. */
  private async connected(workItemId?: string): Promise<PushReceipt[]> {
    const { projects } = await this.store.read()
    return (await this.receipts.list({ workItemId }))
      .filter(isPushReceipt)
      .filter(
        ({ projectId, push }) => (projects[projectId] ?? push).repositoryId === push.repositoryId
      )
  }

  /** Confirms an open push if the branch that another read just found on GitHub has its commit. */
  async observed(
    workItemId: string,
    branch: string,
    contains: (commit: string) => Promise<boolean>
  ): Promise<void> {
    const receipt = await this.latest(workItemId)
    if (
      !receipt ||
      !isOpen(receipt) ||
      this.isRunning(workItemId) ||
      receipt.push.branch !== branch ||
      !(await contains(receipt.push.commit))
    )
      return
    await this.recordPushed(receipt)
    await this.receipts.settle(receipt.id, pushedResult(receipt))
  }

  activeWork(): ActiveWork[] {
    return [...this.running].map(([workItemId, { push, startedAt }]) => ({
      id: `push:${workItemId}`,
      activity: 'pushing',
      usesRunPlace: false,
      waiting: false,
      projectId: push.projectId,
      workItemId,
      ideaId: null,
      conversationId: null,
      providerId: null,
      sessionId: null,
      startedAt
    }))
  }

  private start(push: BranchPush): Promise<PushResult> {
    const { workItemId } = push
    const result = Promise.withResolvers<PushResult>()
    const running: RunningPush = {
      push,
      step: 'checking',
      startedAt: new Date().toISOString(),
      result: result.promise
    }
    this.running.set(workItemId, running)
    this.options.activeWorkChanged()
    this.announce()
    result.resolve(
      trackWorkItemOperation(workItemId, () => this.run(running)).finally(() => {
        this.running.delete(workItemId)
        const { next } = running
        if (next) next.result.resolve(this.start(next.push))
        else this.options.activeWorkChanged()
        this.announce()
        this.options.ended()
      })
    )
    return result.promise
  }

  private async run(running: RunningPush): Promise<PushResult> {
    const { push } = running
    this.client.forget()
    let receipt = await this.openReceipt(push)
    const isNew = receipt.state === 'saved'
    if (receipt.state === 'unknown') {
      const checked = await this.receipts.check(receipt.id)
      if (checked.state !== 'failed') return checked
      receipt = { ...receipt, ...checked }
    } else if (receipt.state === 'confirmed') {
      // If GitHub cannot be read, whoever asked is told, and the earlier result stays.
      if ((await this.check(receipt)).outcome === 'found') return receipt
      receipt = await this.begin(push)
    } else if (!isNew) {
      const check = await this.check(receipt).catch(() => null)
      if (check?.outcome === 'found') return this.settlePushed(receipt)
    }
    if (!push.createsBranch)
      try {
        await this.options.validate(push)
      } catch (error) {
        // Whoever asked is told why.
        const kept = await this.settleFailed(receipt, error)
        if (!isNew || !isRefusal(error)) return kept
        await this.receipts.dismiss(receipt.id)
        throw error
      }
    let sent = false
    try {
      const { approval } = push
      const { binding, branch, headCommit } = approval
      const cwd = await this.projects.workspaces.directory(push.workItemId)
      const target = await this.options.workspace.pushTarget(cwd, binding)
      const remote = await this.options.workspace.remoteBranch(cwd, target, branch, headCommit)
      if (push.createsBranch && remote.head) {
        await this.settleFailed(receipt, new GitHubError(branchExists))
        // A retry from outside this service still settles its receipt.
        if (receipt.state !== 'requested') await this.receipts.dismiss(receipt.id)
        return null
      }
      if (remote.hasCommit) return await this.settlePushed(receipt)
      const current = await this.connection.writableBinding(push.projectId)
      if (JSON.stringify(current) !== JSON.stringify(binding))
        throw new GitHubError('GitHub configuration changed. Refresh before pushing the branch.')
      const { workspace } = await this.saved.item(push.workItemId)
      const commits = await this.options.workspace.countCommits(
        cwd,
        remote.head ?? workspace?.baseCommit ?? headCommit,
        headCommit
      )
      receipt = { ...receipt, push: { ...receipt.push, commits } }
      // A retry from outside this service has already marked the receipt.
      if (receipt.state !== 'requested') await this.receipts.requested(receipt.id, receipt.push)
      sent = true
      this.setStep(running, 'pushing')
      const failure = await this.send(cwd, target, push).then(
        () => null,
        (error: unknown) => ({ error })
      )
      this.setStep(running, 'confirming')
      const after = await this.options.workspace.remoteBranch(cwd, target, branch, headCommit)
      if (after.hasCommit || (!failure && after.head)) return await this.settlePushed(receipt)
      return await this.settleFailed(
        receipt,
        failure?.error ?? new GitHubError('GitHub does not show the branch after the push.')
      )
    } catch (error) {
      if (!sent) return this.settleFailed(receipt, error)
      reportUnexpectedError(error)
      return this.receipts.settle(receipt.id, {
        state: 'unknown',
        error: 'The push was sent, but its result on GitHub could not be read.'
      })
    }
  }

  private send(cwd: string, target: string, push: BranchPush): Promise<void> {
    const { approval, createsBranch } = push
    const { binding, branch, headCommit } = approval
    return createsBranch
      ? this.options.workspace.createBranch(
          cwd,
          target,
          branch,
          headCommit,
          binding.pushTimeoutMinutes
        )
      : this.options.workspace.push(cwd, approval)
  }

  /** The receipt of an earlier attempt at the same push, or a new one. */
  private async openReceipt(push: BranchPush): Promise<PushReceipt> {
    const { binding, branch, headCommit } = push.approval
    const latest = await this.latest(push.workItemId)
    return latest?.push.commit === headCommit &&
      latest.push.branch === branch &&
      latest.push.repositoryId === binding.repositoryId
      ? latest
      : this.begin(push)
  }

  private async begin({
    projectId,
    workItemId,
    approval,
    createsBranch
  }: BranchPush): Promise<PushReceipt> {
    const { binding, branch, headCommit, skipReview = false } = approval
    const push: OperationPush = {
      repositoryId: binding.repositoryId,
      branch,
      commit: headCommit,
      commits: null,
      createsBranch,
      skipReview
    }
    const receipt = await this.receipts.begin({
      kind: 'push',
      effect: 'edit',
      projectId,
      workItemId,
      destination: `${binding.owner}/${binding.repository}`,
      push
    })
    return { ...receipt, push }
  }

  /** The same push again, with the current settings of the connection. */
  private async recorded({ projectId, workItemId, push }: PushReceipt): Promise<BranchPush> {
    const { repositoryId, branch, commit, createsBranch, skipReview } = push
    const binding = (await this.store.read()).projects[projectId]
    if (!workItemId || binding?.repositoryId !== repositoryId)
      throw new GitHubError(
        'This Project is no longer connected to the repository of this push. Connect it again first.'
      )
    return {
      projectId,
      workItemId,
      approval: {
        headCommit: commit,
        branch,
        binding,
        ...(skipReview ? { skipReview: true as const } : {})
      },
      createsBranch
    }
  }

  private async check(receipt: OperationReceipt): Promise<OperationCheck> {
    if (!isPushReceipt(receipt)) return { outcome: 'unavailable' }
    const { workItemId, approval } = await this.recorded(receipt)
    const cwd = await this.projects.workspaces.directory(workItemId)
    const { workspace } = this.options
    const { hasCommit } = await workspace.remoteBranch(
      cwd,
      await workspace.pushTarget(cwd, approval.binding),
      approval.branch,
      approval.headCommit
    )
    if (!hasCommit) return { outcome: 'notFound' }
    await this.recordPushed(receipt)
    return pushedResult(receipt)
  }

  /** Answers a retry that did not start here, such as one from a list of all operations. */
  private async repeat(receipt: OperationReceipt): Promise<OperationResult> {
    if (!isPushReceipt(receipt)) throw new GitHubError('This push cannot be repeated.')
    const result = await this.push(await this.recorded(receipt))
    return result?.state === 'confirmed'
      ? { state: 'confirmed', remote: result.remote }
      : {
          state: result?.state === 'unknown' ? 'unknown' : 'failed',
          error: result?.error ?? branchExists
        }
  }

  private async settlePushed(receipt: PushReceipt): Promise<OperationReceipt> {
    await this.recordPushed(receipt)
    return this.receipts.settle(receipt.id, pushedResult(receipt))
  }

  private settleFailed(receipt: PushReceipt, error: unknown): Promise<OperationReceipt> {
    return this.receipts.settle(receipt.id, {
      state: 'failed',
      error: userMessage(error, 'The push could not be prepared. Local work is preserved.')
    })
  }

  /** Records a push in the timeline once, and drops earlier attempts that it includes. */
  private async recordPushed({ id, workItemId, push }: PushReceipt): Promise<void> {
    if (!workItemId) return
    const { repositoryId, branch, commit } = push
    await this.saved.updateItem(workItemId, (item) =>
      item.timeline.some(
        (entry) =>
          entry.type === 'changes_pushed_to_github' &&
          entry.payload.repositoryId === repositoryId &&
          entry.payload.branch === branch &&
          entry.payload.commit === commit
      )
        ? item
        : {
            ...item,
            timeline: [
              ...item.timeline,
              createWorkItemTimelineEntry({
                type: 'changes_pushed_to_github',
                description: 'Changes pushed to GitHub.',
                payload: { repositoryId, branch, commit }
              })
            ]
          }
    )
    for (const earlier of await this.receipts.list({ workItemId }))
      if (earlier.id !== id && isPushReceipt(earlier) && isOpen(earlier))
        await this.receipts.dismiss(earlier.id)
  }

  private setStep(running: RunningPush, step: GitHubPushStep): void {
    running.step = step
    this.announce()
  }

  /** Sends the pushes to every window. */
  announce(): void {
    void this.snapshot().then(this.options.changed).catch(reportUnexpectedError)
  }
}
