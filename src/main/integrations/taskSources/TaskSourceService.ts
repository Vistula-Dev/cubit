import { ExpiringCache } from '../../ExpiringCache.ts'
import { mapConcurrently } from '../../mapConcurrently.ts'
import { userMessage } from '../../UserFacingError.ts'
import type {
  TaskSourceReply,
  TaskSourceRequest,
  TaskSourceSnapshot
} from '../../../shared/integrations/taskSources/contracts.ts'
import type { TaskEdit } from '../../../shared/integrations/taskSources/metadata.ts'
import type { PublicationPreview } from '../../../shared/integrations/taskSources/publication.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import {
  taskSourceBindingSchema,
  mappedTaskStatus,
  type ExternalTask,
  type TaskSourceBinding,
  type TaskSourceList
} from '../../../shared/integrations/taskSources/externalTask.ts'
import {
  getWorkItemLifecycle,
  type WorkItemLifecycle
} from '../../../shared/workItems/workItemLifecycle.ts'
import { isConversationTurnActive } from '../../../shared/conversations.ts'
import { isPlanningEstimatePending } from '../../../shared/workItems/planning.ts'
import type { PersistenceService, PersistedAppState } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import { assignment, bindingCovers, isLinkedTo, type LinkedItem } from './externalTask.ts'
import { reconcileTask, routed, unavailable } from './reconcileTask.ts'
import { taskChanges } from './taskChanges.ts'
import type {
  DiscoveredTask,
  RemoteTask,
  TaskSourceClient,
  TaskSourceCredentials
} from './TaskSourceAdapter.ts'
import type { TaskSourceDescriptor } from './TaskSourceDescriptor.ts'
import { TaskSourceError } from './TaskSourceError.ts'
import { TaskSourcePublication } from './TaskSourcePublication.ts'

/** How many linked tasks are read at a time. */
const concurrentReads = 6

interface RefreshScope {
  projectId?: string
  workItemId?: string
}

export function hasTaskProgress(item: WorkItemData, state: PersistedAppState): boolean {
  return Boolean(
    item.externalTask?.touched ||
    item.workspace ||
    item.promotion ||
    item.manualPlanningResult ||
    item.implementationRuns.length ||
    item.timeline.some(({ type }) => type !== 'work_item_created') ||
    state.conversations.some(({ workItemId }) => workItemId === item.id)
  )
}
/** A stage change and pull request link that the tracker does not have yet. */
interface StageUpdate {
  list: TaskSourceList
  stage: WorkItemLifecycle
  event: string
  /** The mapped status or label to set, if the stage changed to one with a mapping. */
  target: string | undefined
  newPR: string | null
}

function acceptsUpdates({ externalTask: task }: LinkedItem, accountId: number): boolean {
  return (
    task.accountId === accountId &&
    !task.archived &&
    !task.pendingEdit &&
    !task.notice &&
    !['unavailable', 'conflict'].includes(task.availability)
  )
}

/**
 * Keeps linked Work Items and the tasks of one tracker in step. Changes run one at a time, and
 * remote values never change accepted scope.
 */
export class TaskSourceService {
  private readonly source: TaskSourceDescriptor
  private readonly credentials: TaskSourceCredentials
  private readonly client: TaskSourceClient
  private readonly changed: () => void
  private readonly pullRequest: (item: WorkItemData) => Promise<string | null>
  private readonly saved: SavedState
  private readonly publication: TaskSourcePublication
  /** Remote checks before execution, which rapid follow-up Turns on a Work Item share. */
  private readonly checks = new ExpiringCache<void>(30_000)
  private queue: Promise<unknown> = Promise.resolve()
  private refreshing: Promise<void> | null = null
  private refreshError: string | null = null
  private nextRefreshAt: string | null = null
  private closed = false
  constructor(
    source: TaskSourceDescriptor,
    persistence: PersistenceService,
    credentials: TaskSourceCredentials,
    client: TaskSourceClient,
    changed: () => void,
    pullRequest: (item: WorkItemData) => Promise<string | null>
  ) {
    this.source = source
    this.credentials = credentials
    this.client = client
    this.changed = changed
    this.pullRequest = pullRequest
    this.saved = new SavedState(persistence)
    this.publication = new TaskSourcePublication(source, this.saved, credentials, client)
  }

  private linked = (item: WorkItemData): item is LinkedItem => isLinkedTo(item, this.source.vendor)

  private binding(state: PersistedAppState, projectId: string): TaskSourceBinding | null {
    return state.projects.find(({ id }) => id === projectId)?.[this.source.bindingKey] ?? null
  }

  /** The ids of the Projects that take tasks of an account from any of these Lists, in order. */
  private projectsFedBy(state: PersistedAppState, accountId: number, listIds: string[]): string[] {
    return state.projects
      .filter((project) => {
        const binding = project[this.source.bindingKey]
        return (
          binding?.accountId === accountId && binding.lists.some(({ id }) => listIds.includes(id))
        )
      })
      .map(({ id }) => id)
      .sort()
  }

  private get unavailableNotice(): string {
    return `${this.source.taskLabel} unavailable. It may be deleted or inaccessible. Local work is preserved.`
  }

  /** Runs an operation after those already waiting, then announces that the state may have changed. */
  exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => {
      if (this.closed)
        throw new TaskSourceError(`${this.source.label} synchronization is shutting down.`)
      try {
        return await operation()
      } finally {
        if (!this.closed) this.changed()
      }
    })
    this.queue = next.catch(() => undefined)
    return next
  }
  state(): Promise<PersistedAppState> {
    return this.saved.state()
  }
  private async change(update: (state: PersistedAppState) => PersistedAppState): Promise<void> {
    if (this.closed)
      throw new TaskSourceError(`${this.source.label} synchronization is shutting down.`)
    await this.saved.update(update)
  }
  private updateItem(
    id: string,
    update: (item: LinkedItem, state: PersistedAppState) => WorkItemData
  ): Promise<void> {
    return this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === id && this.linked(item) ? update(item, state) : item
      )
    }))
  }
  private updateTask(id: string, changes: Partial<ExternalTask>): Promise<void> {
    return this.updateItem(id, (item) => ({
      ...item,
      externalTask: { ...item.externalTask, ...changes }
    }))
  }
  /** What every successful reply contains. */
  async snapshot(): Promise<{ ok: true } & TaskSourceSnapshot> {
    const state = await this.state()
    return {
      ok: true,
      account: (await this.credentials.read()).account,
      projects: state.projects.map((project) => ({
        id: project.id,
        name: project.name,
        binding: project[this.source.bindingKey] ?? null
      })),
      items: state.workItems.filter(this.linked).map((item) => ({
        id: item.id,
        projectId: item.projectId,
        name: item.name,
        description: item.externalTask.confirmedDescription ?? item.description,
        task: item.externalTask
      })),
      publications: state.workItems.flatMap((item) =>
        item[this.source.publicationKey]
          ? [{ workItemId: item.id, outcome: item[this.source.publicationKey]! }]
          : []
      ),
      localItems: state.workItems
        .filter((item) => !item.externalTask)
        .map(({ id, projectId, name }) => ({ id, projectId, name })),
      history: state.workItems.flatMap((item) =>
        (item.taskSourceHistory ?? [])
          .filter((task) => task.vendor === this.source.vendor)
          .map((task) => ({ workItemId: item.id, task }))
      ),
      refreshError: this.refreshError,
      nextRefreshAt: this.nextRefreshAt
    }
  }
  /** Applies one change and answers with the state after it. */
  apply(operation: () => Promise<void>): Promise<{ ok: true } & TaskSourceSnapshot> {
    return this.exclusive(async () => {
      await operation()
      this.refreshError = null
      return this.snapshot()
    })
  }

  /** Answers a request that the tracker's own service has already validated. */
  async answer(command: TaskSourceRequest): Promise<TaskSourceReply> {
    switch (command.action) {
      case 'state':
        return this.snapshot()
      case 'refresh':
        await this.refresh(command)
        return this.snapshot()
      case 'taskOptions':
        return this.exclusive(async () => {
          const { externalTask } = await this.requireEditableItem(command.workItemId)
          const taskOptions = await this.client.taskOptions(externalTask.id, externalTask.listId)
          return { ...(await this.snapshot()), taskOptions }
        })
      case 'previewPublish':
        return this.exclusive(async () => {
          const publicationPreviews = await this.publication.preview(
            command.projectId,
            command.listId,
            command.workItemIds,
            command.parentId
          )
          return { ...(await this.snapshot()), publicationPreviews }
        })
      case 'previewLink':
        return this.exclusive(async () => {
          const linkPreview = await this.publication.previewLink(
            command.projectId,
            command.taskId,
            command.workItemId
          )
          return { ...(await this.snapshot()), linkPreview }
        })
      case 'lists':
        return this.exclusive(async () => {
          const lists = await this.remoteLists(command.ids)
          return { ...(await this.snapshot()), lists }
        })
      case 'publish':
        return this.apply(() => this.publish(command.previews))
      case 'reconcilePublication':
        return this.apply(() => this.publication.reconcile(command.workItemId, command.taskId))
      case 'link':
        return this.apply(() => this.publication.link(command.preview))
      case 'unlink':
        return this.apply(() => this.publication.unlink(command.workItemId))
      case 'bind':
        return this.apply(() => this.bind(command))
      case 'resolve':
        return this.apply(() => this.resolve(command))
      case 'route':
        return this.apply(() => this.route(command))
      case 'edit':
        return this.apply(() => this.edit(command))
      case 'retryEdit':
        return this.apply(() => this.retryEdit(command.workItemId))
      case 'discardEdit':
        return this.apply(() => this.discardEdit(command.workItemId))
    }
  }

  publish(previews: PublicationPreview[]): Promise<void> {
    return this.publication.publish(previews)
  }

  private async remoteLists(ids: string[]): Promise<TaskSourceBinding['lists']> {
    const lists: TaskSourceBinding['lists'] = []
    for (const id of new Set(ids)) {
      const list = await this.client.list(id)
      lists.push({
        id: list.id,
        name: list.name,
        statuses: list.mappingValues,
        mappings: {}
      })
    }
    return lists
  }

  private async retryEdit(workItemId: string): Promise<void> {
    const item = (await this.state()).workItems.find(({ id }) => id === workItemId)
    const pending = item?.externalTask?.pendingEdit
    if (!pending) throw new TaskSourceError('No approved pending edit exists.')
    await this.edit(pending.command, true, pending.mappingEvent)
  }

  private discardEdit(workItemId: string): Promise<void> {
    return this.updateItem(workItemId, (item) => ({
      ...item,
      externalTask: {
        ...item.externalTask,
        lastEvent: item.externalTask.pendingEdit?.mappingEvent ?? item.externalTask.lastEvent,
        pendingEdit: undefined,
        writeError: null
      }
    }))
  }

  private async bind(command: Extract<TaskSourceRequest, { action: 'bind' }>): Promise<void> {
    const binding = command.binding && (await this.verifiedBinding(command.binding))
    await this.change((state) => {
      if (!state.projects.some(({ id }) => id === command.projectId))
        throw new TaskSourceError('Project was not found.')
      if (
        !command.reviewedLinkedChanges &&
        state.workItems.some(
          (item) =>
            item.projectId === command.projectId &&
            this.linked(item) &&
            !bindingCovers(binding, item.externalTask)
        )
      )
        throw new TaskSourceError(
          'Review the linked Work Items before disconnecting or changing their destination.'
        )
      if (
        binding &&
        state.projects.some(
          (project) =>
            project.id !== command.projectId &&
            project[this.source.bindingKey]?.accountId === binding.accountId &&
            project[this.source.bindingKey]!.lists.some((list) =>
              binding.lists.some(({ id }) => id === list.id)
            )
        )
      )
        throw new TaskSourceError('A selected List already feeds another Project.')
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === command.projectId
            ? {
                ...project,
                [this.source.bindingKey]: binding ? taskSourceBindingSchema.parse(binding) : null
              }
            : project
        )
      }
    })
  }
  /** Checks a chosen connection against the tracker and takes over its current List details. */
  private async verifiedBinding(binding: TaskSourceBinding): Promise<TaskSourceBinding> {
    if (binding.vendor !== this.source.vendor)
      throw new TaskSourceError('Task source vendor mismatch.')
    const { account } = await this.credentials.read()
    if (!account || (await this.client.account()).id !== account.id)
      throw new TaskSourceError(
        `Reconnect the original ${this.source.label} identity before saving the destination.`
      )
    if (account.id !== binding.accountId)
      throw new TaskSourceError(
        `Refresh the connected ${this.source.label} account before saving settings.`
      )
    const lists: TaskSourceBinding['lists'] = []
    for (const list of binding.lists) {
      const current = await this.client.list(list.id)
      if (Object.values(list.mappings).some((value) => !current.mappingValues.includes(value)))
        throw new TaskSourceError(
          `A configured ${this.source.mappedField === 'labels' ? 'label' : 'status'} no longer exists. Refresh Lists before saving.`
        )
      lists.push({ ...list, name: current.name, statuses: current.mappingValues })
    }
    return { ...binding, lists }
  }

  private async resolve(command: Extract<TaskSourceRequest, { action: 'resolve' }>): Promise<void> {
    const item = (await this.state()).workItems.find(({ id }) => id === command.workItemId)
    if (!item || !this.linked(item)) throw new TaskSourceError('Linked Work Item was not found.')
    if (command.resolution === 'keep') {
      if (item.externalTask.availability === 'conflict')
        throw new TaskSourceError(
          'Choose a Project through the routing controls before keeping this task.'
        )
      const binding = this.binding(await this.state(), item.projectId)
      const account = (await this.credentials.read()).account
      if (account?.id !== item.externalTask.accountId || !bindingCovers(binding, item.externalTask))
        throw new TaskSourceError(
          `Reconnect this task’s original ${this.source.label} account, Project, and List first.`
        )
      const task = await this.client.task(item.externalTask.id)
      await this.updateItem(item.id, (current) => ({
        ...current,
        externalTask: {
          ...current.externalTask,
          notice: null,
          archived: false,
          availability: task.assignees.some(({ id }) => id === account.id)
            ? 'assigned'
            : 'unassigned',
          keptAssignment: assignment(task)
        }
      }))
    } else {
      await this.updateItem(item.id, (current, state) => {
        if (
          isPlanningEstimatePending(current) ||
          [...current.implementationRuns, ...current.reviewRuns].some(
            ({ status }) => status === 'active' || status === 'starting'
          ) ||
          state.conversations.some(
            (conversation) =>
              conversation.workItemId === current.id &&
              isConversationTurnActive(conversation.turns.at(-1))
          )
        )
          throw new TaskSourceError('Stop the active agent before archiving this Work Item.')
        return {
          ...current,
          externalTask: { ...current.externalTask, archived: true, notice: null }
        }
      })
    }
  }
  private async route(command: Extract<TaskSourceRequest, { action: 'route' }>): Promise<void> {
    await this.updateItem(command.workItemId, (item, state) => {
      const target = this.binding(state, command.projectId)
      const list = target?.lists.find(({ id }) => item.externalTask.listIds.includes(id))
      if (
        item.externalTask.availability !== 'conflict' ||
        !list ||
        !target ||
        target.accountId !== item.externalTask.accountId
      )
        throw new TaskSourceError('Choose a Project whose selected Lists contain this task.')
      if (item.projectId !== command.projectId && hasTaskProgress(item, state))
        throw new TaskSourceError(
          'A progressed Work Item cannot change Projects. Keep its current Project or remove the overlapping List selection.'
        )
      const { accountId, listIds } = item.externalTask
      const candidates = this.projectsFedBy(state, accountId, listIds).join(',')
      return {
        ...item,
        projectId: command.projectId,
        externalTask: {
          ...item.externalTask,
          listId: list.id,
          keptRoute: `${candidates}:${command.projectId}`,
          availability: 'assigned',
          notice: null
        }
      }
    })
  }
  /** Saves an approved edit, uploads it, and keeps it with its failure if that does not work. */
  async edit(command: TaskEdit, retry = false, mappingEvent?: string): Promise<void> {
    await this.updateItem(command.workItemId, (item) => {
      if (
        command.association.taskId !== item.externalTask.id ||
        command.association.accountId !== item.externalTask.accountId ||
        command.association.listId !== item.externalTask.listId
      )
        throw new TaskSourceError(
          `The reviewed ${this.source.label} association changed. Review this edit again.`
        )
      if (item.externalTask.pendingEdit && !retry)
        throw new TaskSourceError('Resolve or discard the existing approved edit first.')
      return {
        ...item,
        externalTask: {
          ...item.externalTask,
          pendingEdit: {
            command,
            mappingEvent,
            createdAt: item.externalTask.pendingEdit?.createdAt ?? new Date().toISOString(),
            state: 'pending',
            error: null
          }
        }
      }
    })
    try {
      await this.applyEdit(command, mappingEvent)
      await this.updateTask(command.workItemId, { pendingEdit: undefined })
    } catch (error) {
      await this.updateItem(command.workItemId, (item) => ({
        ...item,
        externalTask: {
          ...item.externalTask,
          pendingEdit: {
            command,
            mappingEvent,
            createdAt: item.externalTask.pendingEdit!.createdAt,
            state: error instanceof TaskSourceError ? error.code : 'failed',
            error: userMessage(error, `${this.source.label} edit failed.`)
          }
        }
      }))
      throw error
    }
  }
  private async applyEdit(command: TaskEdit, mappingEvent?: string): Promise<void> {
    const { item, remote, statuses } = await this.prepareEdit(command.workItemId)
    if (command.labels !== undefined && this.source.mappedField !== 'labels')
      throw new TaskSourceError('Label editing is unavailable for this tracker.')
    const changes = taskChanges(command)
    const changesField = (field: string): boolean =>
      changes.some((change) => change.field === field)
    if (changesField('status') || (mappingEvent && changesField('labels')))
      await this.checkMappedStage(command, item, mappingEvent)
    if (changesField('status') && !statuses.includes(command.status!))
      throw new TaskSourceError('Refresh Project List settings and choose an available status.')
    if (changes.some(({ baseline, desired, read }) => ![baseline, desired].includes(read(remote))))
      throw new TaskSourceError(
        `This task changed in ${this.source.label}. Your draft is retained; reload the current content before saving.`,
        'conflict'
      )
    const missing = changes.filter(({ desired, read }) => read(remote) !== desired)
    const updated = missing.length
      ? await this.client.update(remote, Object.assign({}, ...missing.map(({ body }) => body)))
      : remote
    await this.reconcile(item.id, updated)
    if (changes.some(({ desired, read }) => read(updated) !== desired))
      throw new TaskSourceError(
        `${this.source.label} saved different content. Inspect the refreshed task before retrying; your draft was retained.`,
        'conflict'
      )
  }

  /** Refuses a stage update whose mapping changed, and a manual status that a mapping controls. */
  private async checkMappedStage(
    command: TaskEdit,
    item: LinkedItem,
    mappingEvent?: string
  ): Promise<void> {
    const state = await this.state()
    const latest = state.workItems.find(({ id }) => id === item.id)
    if (!latest) throw new TaskSourceError('Linked Work Item was not found.')
    const binding = this.binding(state, item.projectId)
    const stage = getWorkItemLifecycle(latest.timeline, latest.implementationRuns)
    const mapped = mappedTaskStatus(binding, item.externalTask.listId, stage)
    const { mappedField } = this.source
    if (!mappingEvent) {
      if (mapped && mappedField === 'status')
        throw new TaskSourceError(
          `${this.source.label} status is controlled by the mapping for the current Cubit stage.`
        )
      return
    }
    const applied =
      mappedField === 'labels' ? command.labels?.includes(mapped ?? '') : command.status === mapped
    if (mappingEvent !== `${stage}:${mapped ?? ''}` || !applied)
      throw new TaskSourceError(
        'Status mapping changed. Discard this pending command and review the mapping.',
        'conflict'
      )
  }

  private async prepareEdit(
    id: string
  ): Promise<{ item: LinkedItem; remote: RemoteTask; statuses: string[] }> {
    const item = await this.requireEditableItem(id)
    const { list } = await this.publication.destination(item.projectId, item.externalTask.listId)
    await this.updateTask(item.id, { touched: true })
    const remote = await this.client.task(item.externalTask.id)
    await this.reconcile(item.id, remote)
    await this.requireEditableItem(item.id)
    return { item, remote, statuses: [...(this.source.statuses ?? list.statuses)] }
  }
  private async requireEditableItem(id: string): Promise<LinkedItem> {
    const state = await this.state()
    const item = state.workItems.find((item) => item.id === id)
    const account = (await this.credentials.read()).account
    if (!item || !this.linked(item)) throw new TaskSourceError('Linked Work Item was not found.')
    const binding = this.binding(state, item.projectId)
    if (account?.id !== item.externalTask.accountId || !bindingCovers(binding, item.externalTask))
      throw new TaskSourceError(
        'Reconnect the original account and List before changing this task.'
      )
    if (
      item.externalTask.archived ||
      item.externalTask.notice ||
      ['unavailable', 'conflict'].includes(item.externalTask.availability)
    )
      throw new TaskSourceError(
        `Resolve this task’s ${this.source.label} warning before continuing.`
      )
    return item
  }
  async prepareTaskForExecution(id: string): Promise<void> {
    await this.exclusive(async () => {
      const item = (await this.state()).workItems.find((item) => item.id === id)
      if (!item || !this.linked(item)) return
      await this.requireEditableItem(id)
      const { accountId, id: taskId } = item.externalTask
      await this.checks.get(JSON.stringify([id, accountId, taskId]), () =>
        this.checkForExecution(item)
      )
    })
  }
  private async checkForExecution({ id, externalTask }: LinkedItem): Promise<void> {
    try {
      if ((await this.client.account()).id !== externalTask.accountId)
        throw new TaskSourceError('Reconnect the original tracker account before execution.')
      await this.reconcile(id, await this.client.task(externalTask.id))
    } catch (error) {
      await this.markUnavailable(id)
      throw error
    }
    await this.requireEditableItem(id)
    await this.updateTask(id, { touched: true })
  }
  private async reconcile(id: string, task: RemoteTask): Promise<void> {
    await this.updateItem(id, (item) => reconcileTask(item, task))
  }
  private async markUnavailable(id: string): Promise<void> {
    await this.updateItem(id, (item) =>
      unavailable(item, item.externalTask.archived ? null : this.unavailableNotice)
    )
  }
  refresh(scope: RefreshScope = {}): Promise<void> {
    // A manual item refresh must not be satisfied by an unrelated in-flight board refresh.
    if (!scope.projectId && !scope.workItemId && this.refreshing) return this.refreshing
    const operation = this.exclusive(async () => {
      try {
        const account = (await this.credentials.read()).account
        if (!account) return
        const state = await this.state()
        if ((await this.client.account()).id !== account.id)
          throw new TaskSourceError(
            `Connected ${this.source.label} identity changed. Reconnect the original account.`
          )
        if (scope.workItemId) {
          const item = state.workItems.find(({ id }) => id === scope.workItemId)
          if (!item || !this.linked(item) || item.externalTask.accountId !== account.id)
            throw new TaskSourceError(`Task is not connected to this ${this.source.label} account.`)
          try {
            await this.reconcile(item.id, await this.client.task(item.externalTask.id))
          } catch (error) {
            await this.markUnavailable(item.id)
            throw error
          }
        } else await this.discover(state, account.id, scope.projectId)
        await this.pushStatusUpdates(scope, state)
        this.refreshError = null
      } catch (error) {
        this.refreshError = userMessage(error, `${this.source.label} refresh failed.`)
        throw error
      } finally {
        this.nextRefreshAt =
          this.client.retryAt > Date.now() ? new Date(this.client.retryAt).toISOString() : null
      }
    })
    if (!scope.projectId && !scope.workItemId) {
      this.refreshing = operation
      void operation
        .finally(() => {
          if (this.refreshing === operation) this.refreshing = null
        })
        .catch(() => undefined)
    }
    return operation
  }
  /** Updates the linked Work Items of an account, and which Lists their tasks are in. */
  private async discover(
    state: PersistedAppState,
    accountId: number,
    projectId?: string
  ): Promise<void> {
    const lists = new Set(
      state.projects.flatMap((project) => {
        const binding = project[this.source.bindingKey]
        return binding?.accountId === accountId ? binding.lists.map(({ id }) => id) : []
      })
    )
    if (!lists.size) return
    const discovered =
      (await this.client.assigned?.([...lists], accountId)) ?? new Map<string, DiscoveredTask>()
    const { tasks, failure } = await this.readLinkedTasks(state, accountId, discovered, projectId)
    await this.change((current) => ({
      ...current,
      workItems: current.workItems.map((item) =>
        this.linked(item)
          ? this.refreshed(state, accountId, item, {
              discovered: discovered.get(item.externalTask.id),
              task: tasks.get(item.id)
            })
          : item
      )
    }))
    if (failure) throw failure
  }
  /** The tasks of connected Work Items by Work Item id, with null for those that cannot be read. */
  private async readLinkedTasks(
    state: PersistedAppState,
    accountId: number,
    discovered: Map<string, DiscoveredTask>,
    projectId?: string
  ): Promise<{ tasks: Map<string, RemoteTask | null>; failure: unknown }> {
    const items = state.workItems
      .filter(this.linked)
      .filter(
        ({ externalTask, projectId: owner }) =>
          externalTask.accountId === accountId &&
          !externalTask.archived &&
          (!projectId || owner === projectId) &&
          bindingCovers(this.binding(state, owner), externalTask)
      )
    const tasks = new Map<string, RemoteTask | null>()
    let failure: unknown
    let resting = false
    await mapConcurrently(items, concurrentReads, async ({ id, externalTask }) => {
      if (resting) return
      try {
        const task = discovered.get(externalTask.id)?.task
        tasks.set(id, task ?? (await this.client.task(externalTask.id)))
      } catch (error) {
        // Once the request budget rests, the other reads say nothing about their tasks.
        if (resting) return
        tasks.set(id, null)
        failure = error
        resting = this.client.retryAt > Date.now()
      }
    })
    return { tasks, failure }
  }
  /** One linked Work Item after a refresh. `task` is undefined if the refresh did not read it. */
  private refreshed(
    state: PersistedAppState,
    accountId: number,
    item: LinkedItem,
    { discovered, task }: { discovered?: DiscoveredTask; task?: RemoteTask | null }
  ): LinkedItem {
    if (discovered && item.externalTask.accountId !== accountId)
      return unavailable(
        item,
        `This task is already linked through another ${this.source.label} account. Reconnect its original account to continue.`
      )
    if (task === undefined) return item
    if (task === null) return unavailable(item, this.unavailableNotice)
    if (discovered) {
      const projects = this.projectsFedBy(state, accountId, discovered.listIds)
      return reconcileTask(routed(item, discovered.listIds, projects), task)
    }
    const reconciled = reconcileTask(item, task)
    return this.client.assigned && task.assignees.some(({ id }) => id === accountId)
      ? unavailable(
          reconciled,
          'This assigned task is no longer in the selected Lists. Restore its List membership or archive it locally.'
        )
      : reconciled
  }
  /** Sends mapped stage changes and pull request links of linked Work Items to the tracker. */
  private async pushStatusUpdates(scope: RefreshScope, baseline: PersistedAppState): Promise<void> {
    const account = (await this.credentials.read()).account
    if (!account) return
    const state = await this.state()
    // Most stages have nothing to send, so their events are recorded in one save.
    const quietEvents = new Map<string, string>()
    for (const item of state.workItems.filter(this.linked)) {
      if (
        (scope.projectId && item.projectId !== scope.projectId) ||
        (scope.workItemId && item.id !== scope.workItemId)
      )
        continue
      const binding = this.binding(state, item.projectId)
      const list = binding?.lists.find(({ id }) => id === item.externalTask.listId)
      if (
        !binding ||
        !list ||
        binding.accountId !== account.id ||
        !acceptsUpdates(item, account.id)
      )
        continue
      const update = await this.pendingUpdate(item, binding, list)
      if (!update) continue
      if (!update.target && !update.newPR) {
        quietEvents.set(item.id, update.event)
        continue
      }
      try {
        await this.pushUpdate(
          item,
          update,
          baseline.workItems.find(({ id }) => id === item.id)?.externalTask
        )
      } catch (error) {
        await this.updateTask(item.id, {
          writeError: userMessage(error, `${this.source.label} update failed.`)
        })
        throw error
      }
    }
    if (!quietEvents.size) return
    await this.change((current) => ({
      ...current,
      workItems: current.workItems.map((item) => {
        const lastEvent = quietEvents.get(item.id)
        return lastEvent && this.linked(item)
          ? { ...item, externalTask: { ...item.externalTask, lastEvent, writeError: null } }
          : item
      })
    }))
  }
  /** What the tracker does not know about a Work Item yet, or null if it is up to date. */
  private async pendingUpdate(
    item: LinkedItem,
    binding: TaskSourceBinding,
    list: TaskSourceList
  ): Promise<StageUpdate | null> {
    const { lastEvent, postedPRs } = item.externalTask
    const stage = getWorkItemLifecycle(item.timeline, item.implementationRuns)
    const mapped = mappedTaskStatus(binding, list.id, stage)
    const event = `${stage}:${mapped ?? ''}`
    const pr = binding.commentFallback ? await this.pullRequest(item) : null
    const newPR = pr && !postedPRs.includes(pr) ? pr : null
    if (event === lastEvent && !newPR) return null
    return { list, stage, event, target: event === lastEvent ? undefined : mapped, newPR }
  }
  private async pushUpdate(
    item: LinkedItem,
    update: StageUpdate,
    confirmed: ExternalTask | undefined
  ): Promise<void> {
    const { stage, event, target, newPR } = update
    const taskId = item.externalTask.id
    const remote = await this.client.task(taskId)
    await this.reconcile(item.id, remote)
    const latest = await this.requireEditableItem(item.id)
    if (getWorkItemLifecycle(latest.timeline, latest.implementationRuns) !== stage) return
    if (target)
      await this.edit(this.stageEdit(item, remote, update.list, target, confirmed), false, event)
    if (newPR) await this.client.postPR?.(taskId, newPR)
    await this.updateItem(item.id, (current) => ({
      ...current,
      externalTask: {
        ...current.externalTask,
        lastEvent: event,
        postedPRs: [...new Set([...current.externalTask.postedPRs, ...(newPR ? [newPR] : [])])],
        writeError: null
      }
    }))
  }
  /** The edit that sets the mapped value of a stage and leaves the rest as it is remotely. */
  private stageEdit(
    item: LinkedItem,
    remote: RemoteTask,
    list: TaskSourceList,
    target: string,
    confirmed: ExternalTask | undefined
  ): TaskEdit {
    const { id: taskId, accountId, listId } = item.externalTask
    if (!list.statuses.includes(target))
      throw new TaskSourceError(
        `Mapped ${this.source.label} status is no longer available. Refresh List settings.`
      )
    if (
      confirmed?.id !== taskId ||
      confirmed.accountId !== accountId ||
      confirmed.listId !== listId
    )
      throw new TaskSourceError(
        'Review the changed task association before applying a status mapping.'
      )
    const content = { name: remote.name, description: remote.description }
    const command = {
      action: 'edit' as const,
      workItemId: item.id,
      association: { taskId, accountId, listId },
      ...content
    }
    const baseline = { ...content, status: confirmed.status }
    if (this.source.mappedField === 'status') return { ...command, baseline, status: target }
    const labels = confirmed.labels ?? []
    const mapped = Object.values(list.mappings)
    return {
      ...command,
      baseline: { ...baseline, labels },
      labels: [...labels.filter((label) => !mapped.includes(label)), target]
    }
  }
  async close(): Promise<void> {
    this.closed = true
    await this.queue
  }
}
