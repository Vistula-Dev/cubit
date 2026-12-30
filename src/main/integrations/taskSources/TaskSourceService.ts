import type { StageLookup } from './suggestStage.ts'
import { ExpiringCache } from '../../ExpiringCache.ts'
import { mapConcurrently } from '../../mapConcurrently.ts'
import { reportUnexpectedError, userMessage } from '../../UserFacingError.ts'
import type {
  TaskSourceReply,
  TaskSourceRequest,
  TaskSourceSnapshot
} from '../../../shared/integrations/taskSources/contracts.ts'
import {
  taskFieldLabels,
  type TaskEdit,
  type TaskUploadField
} from '../../../shared/integrations/taskSources/metadata.ts'
import type { PublicationPreview } from '../../../shared/integrations/taskSources/publication.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import {
  taskSourceBindingSchema,
  mappedTaskStatus,
  type ExternalTask,
  type StageUpdateTiming,
  type TaskSourceBinding,
  type TaskSourceList,
  type TaskSyncEvent
} from '../../../shared/integrations/taskSources/externalTask.ts'
import {
  getWorkItemLifecycle,
  type WorkItemLifecycle
} from '../../../shared/workItems/workItemLifecycle.ts'
import {
  isTaskUpdateTimelineEntry,
  type TaskProgressUpdateEntry,
  type TaskPullRequestCommentEntry
} from '../../../shared/workItems/workItemTimeline.ts'
import { assertCanArchive, restoreItem } from '../../workItems/workItemCommands.ts'

import type { PersistenceService, PersistedAppState } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import { assignment, bindingCovers, isLinkedTo, type LinkedItem } from './externalTask.ts'
import { reconcileTask, routed, unavailable } from './reconcileTask.ts'
import { taskChanges } from './taskChanges.ts'
import {
  alreadySetReason,
  failedProgressUpdates,
  findFailedProgressUpdate,
  findUnresolvedComment,
  hasMappedTarget,
  hasUnresolvedUpdateFailure,
  parseMappingEvent,
  previousMappedValue,
  taskUpdateReference,
  upsertProgressUpdateEntry,
  upsertPullRequestCommentEntry
} from './updateTimeline.ts'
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

/** What the running operation has already read, so that an update does not read it again. */
interface KnownReads {
  accountVerified?: boolean
  task?: RemoteTask
}

export function hasTaskProgress(item: WorkItemData, state: PersistedAppState): boolean {
  return Boolean(
    item.externalTask?.touched ||
    item.workspace ||
    item.promotion ||
    item.manualPlanningResult ||
    item.implementationRuns.length ||
    item.timeline.some(
      (entry) => entry.type !== 'work_item_created' && !isTaskUpdateTimelineEntry(entry)
    ) ||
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
/** An editable Work Item with its task and the available statuses, as just read. */
interface PreparedEdit {
  item: LinkedItem
  remote: RemoteTask
  statuses: string[]
}

/** Max delay accepted by Node's setTimeout before clamping. */
const maxTimerDelayMs = 2_147_483_647

function acceptsTaskWrites(
  { externalTask: task, archivedAt }: LinkedItem,
  accountId: number
): boolean {
  return (
    task.accountId === accountId &&
    !archivedAt &&
    !task.notice &&
    !['unavailable', 'conflict'].includes(task.availability)
  )
}

/** The failed update of an earlier stage, which gives way unless its conflict needs a decision. */
function supersededUpdate(
  pending: ExternalTask['pendingEdit'],
  event: string
): ReturnType<typeof parseMappingEvent> {
  return pending?.mappingEvent && pending.mappingEvent !== event && pending.state !== 'conflict'
    ? parseMappingEvent(pending.mappingEvent)
    : null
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
  private readonly stageLookup?: StageLookup
  private readonly pullRequest: (item: WorkItemData) => Promise<string | null>
  private readonly saved: SavedState
  private readonly publication: TaskSourcePublication
  /** Remote checks before execution, which rapid follow-up Turns on a Work Item share. */
  private readonly checks = new ExpiringCache<void>(30_000)
  private readonly retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly restoring: Promise<void>
  private queue: Promise<unknown> = Promise.resolve()
  private refreshing: Promise<void> | null = null
  private refreshError: string | null = null
  private closed = false
  private readonly unsubscribe: () => void
  constructor(
    source: TaskSourceDescriptor,
    persistence: PersistenceService,
    credentials: TaskSourceCredentials,
    client: TaskSourceClient,
    changed: () => void,
    pullRequest: (item: WorkItemData) => Promise<string | null>,
    stageLookup?: StageLookup
  ) {
    this.source = source
    this.credentials = credentials
    this.client = client
    this.changed = changed
    this.pullRequest = pullRequest
    this.stageLookup = stageLookup
    this.saved = new SavedState(persistence)
    this.publication = new TaskSourcePublication(source, this.saved, credentials, client)
    this.restoring = this.restoreScheduledRetries().catch(() => undefined)
    this.queue = this.restoring
    this.unsubscribe = persistence.onSaved((state, previous) =>
      this.sendChangedStages(state, previous)
    )
  }

  private linked = (item: WorkItemData): item is LinkedItem => isLinkedTo(item, this.source.vendor)

  private binding(state: PersistedAppState, projectId: string): TaskSourceBinding | null {
    return state.projects.find(({ id }) => id === projectId)?.[this.source.bindingKey] ?? null
  }

  private sendsOnStageChange(binding: TaskSourceBinding): boolean {
    return !this.source.asksForStageUpdates || binding.stageUpdates === 'stage'
  }

  /** Whether the user still has to say when the mapped updates that wait in a Project are sent. */
  private awaitsStageUpdateAnswer(state: PersistedAppState, projectId: string): boolean {
    const binding = this.binding(state, projectId)
    return (
      this.source.asksForStageUpdates &&
      !!binding &&
      !binding.stageUpdates &&
      state.workItems.some((item) => {
        if (item.projectId !== projectId || !this.linked(item)) return false
        const { target } = this.stageUpdate(item, binding)
        return !!target && acceptsTaskWrites(item, binding.accountId)
      })
    )
  }

  /** Queues the mapped updates of linked Work Items whose stage a save changed. */
  private sendChangedStages(state: PersistedAppState, previous: PersistedAppState): void {
    if (state.workItems === previous.workItems) return
    const priorItems = new Map(previous.workItems.map((item) => [item.id, item]))
    for (const item of state.workItems) {
      const prior = priorItems.get(item.id)
      if (!prior || prior === item || item.archivedAt || !this.linked(item) || !this.linked(prior))
        continue
      const { id, accountId, listId } = item.externalTask
      if (
        prior.projectId !== item.projectId ||
        prior.externalTask.id !== id ||
        prior.externalTask.accountId !== accountId ||
        prior.externalTask.listId !== listId
      )
        continue
      const stage = getWorkItemLifecycle(item.timeline, item.implementationRuns)
      if (stage === getWorkItemLifecycle(prior.timeline, prior.implementationRuns)) continue
      const binding = this.binding(state, item.projectId)
      if (!binding || !mappedTaskStatus(binding, listId, stage)) continue
      if (this.sendsOnStageChange(binding))
        // The timeline keeps a failed update, so the stage change itself never fails.
        void this.exclusive(() => this.sendStageUpdate(item.id)).catch(reportUnexpectedError)
      else if (!binding.stageUpdates) this.changed()
    }
  }

  /** Sends the update for the stage a Work Item has by now, which may be later than the queued one. */
  private async sendStageUpdate(workItemId: string): Promise<void> {
    const state = await this.state()
    const item = state.workItems.find(({ id }) => id === workItemId)
    const binding = item && this.binding(state, item.projectId)
    if (!binding || !this.sendsOnStageChange(binding)) return
    await this.pushStatusUpdates({ workItemId }, state, {}, false)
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
    await this.restoring
    const state = await this.state()
    return {
      ok: true,
      account: (await this.credentials.read()).account,
      projects: state.projects.map((project) => ({
        id: project.id,
        name: project.name,
        binding: project[this.source.bindingKey] ?? null,
        awaitsStageUpdateAnswer: this.awaitsStageUpdateAnswer(state, project.id)
      })),
      items: state.workItems.filter(this.linked).map((item) => ({
        id: item.id,
        projectId: item.projectId,
        name: item.name,
        description: item.externalTask.confirmedDescription ?? item.description,
        archivedAt: item.archivedAt,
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
      nextRefreshAt:
        this.client.retryAt > Date.now() ? new Date(this.client.retryAt).toISOString() : null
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
      case 'suggestStage': {
        if (!this.stageLookup) throw new TaskSourceError('Stage suggestions are unavailable.')
        const task = await this.client.task(command.taskId)
        if (task.id !== command.taskId)
          throw new TaskSourceError('The tracker returned another task.')
        await this.publication.destination(command.projectId, task.listId)
        const suggestion = await this.stageLookup(command.projectId, {
          vendor: this.source.vendor,
          id: task.id,
          url: task.url,
          status: task.status
        })
        return { ...(await this.snapshot()), suggestion }
      }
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
      case 'answerStageUpdates':
        return this.apply(() => this.answerStageUpdates(command.projectId, command.when))
      case 'resolve':
        return this.apply(() => this.resolve(command))
      case 'route':
        return this.apply(() => this.route(command))
      case 'edit':
        return this.exclusive(async () => {
          const fields = await this.runEdit(command, true)
          this.refreshError = null
          return { ...(await this.snapshot()), fields }
        })
      case 'retryEdit':
        return this.apply(() => this.retryEdit(command.workItemId))
      case 'discardEdit':
        return this.apply(() => this.discardEdit(command.workItemId))
      case 'retryUpdate':
        return this.apply(() => this.retryUpdate(command.workItemId, command.entryId))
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
    const state = await this.state()
    const item = state.workItems.find(({ id }) => id === workItemId)
    const pending = item?.externalTask?.pendingEdit
    if (!item || !this.linked(item) || !pending)
      throw new TaskSourceError('No approved pending edit exists.')
    const parsed = pending.mappingEvent ? parseMappingEvent(pending.mappingEvent) : null
    const binding = this.binding(state, item.projectId)
    const list = binding?.lists.find(({ id }) => id === item.externalTask.listId)
    if (!parsed || !list) {
      await this.edit(pending.command, true, pending.mappingEvent)
      return
    }
    const existing = findFailedProgressUpdate(
      item.timeline,
      this.source.vendor,
      item.externalTask.id,
      parsed.stage,
      parsed.target
    )
    const confirmed: ExternalTask = {
      ...item.externalTask,
      status: pending.command.baseline.status,
      labels: pending.command.baseline.labels ?? item.externalTask.labels
    }
    await this.pushProgressUpdate(
      item,
      {
        list,
        stage: parsed.stage,
        event: pending.mappingEvent!,
        target: parsed.target,
        newPR: null
      },
      confirmed,
      { entryId: existing?.id }
    )
  }

  private async discardEdit(workItemId: string): Promise<void> {
    await this.updateItem(workItemId, (item) => {
      const parsed = item.externalTask.pendingEdit?.mappingEvent
        ? parseMappingEvent(item.externalTask.pendingEdit.mappingEvent)
        : null
      const existing = parsed
        ? findFailedProgressUpdate(
            item.timeline,
            this.source.vendor,
            item.externalTask.id,
            parsed.stage,
            parsed.target
          )
        : undefined
      if (existing) this.clearRetryTimer(existing.id)
      const timeline =
        existing && (existing.payload.autoRetry === 'scheduled' || existing.payload.retryAt)
          ? upsertProgressUpdateEntry(
              item.timeline,
              this.source.label,
              { ...existing.payload, retryAt: null, autoRetry: 'none' },
              { entryId: existing.id }
            ).timeline
          : item.timeline
      return {
        ...item,
        timeline,
        externalTask: {
          ...item.externalTask,
          lastEvent: item.externalTask.pendingEdit?.mappingEvent ?? item.externalTask.lastEvent,
          pendingEdit: undefined,
          writeError: null
        }
      }
    })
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
  private async answerStageUpdates(projectId: string, when: StageUpdateTiming): Promise<void> {
    await this.change((state) => {
      const binding = this.binding(state, projectId)
      if (!binding) throw new TaskSourceError(`Connect this Project to ${this.source.label} first.`)
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === projectId
            ? { ...project, [this.source.bindingKey]: { ...binding, stageUpdates: when } }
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
      await this.updateItem(item.id, (current, state) => ({
        ...restoreItem(current, state),
        externalTask: {
          ...current.externalTask,
          notice: null,
          availability: task.assignees.some(({ id }) => id === account.id)
            ? 'assigned'
            : 'unassigned',
          keptAssignment: assignment(task)
        }
      }))
    } else {
      await this.updateItem(item.id, (current, state) => {
        assertCanArchive(current, state)
        return {
          ...current,
          archivedAt: new Date().toISOString(),
          externalTask: { ...current.externalTask, notice: null }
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
    await this.runEdit(command, retry, mappingEvent)
  }
  private async runEdit(
    command: TaskEdit,
    retry = false,
    mappingEvent?: string,
    prepared?: PreparedEdit
  ): Promise<TaskUploadField[]> {
    await this.updateItem(command.workItemId, (item) => {
      if (
        command.association.taskId !== item.externalTask.id ||
        command.association.accountId !== item.externalTask.accountId ||
        command.association.listId !== item.externalTask.listId
      )
        throw new TaskSourceError(
          `The reviewed ${this.source.label} association changed. Review this edit again.`
        )
      if (
        item.externalTask.pendingEdit &&
        (!retry ||
          (item.externalTask.pendingEdit.mappingEvent !== mappingEvent &&
            !(mappingEvent && supersededUpdate(item.externalTask.pendingEdit, mappingEvent))))
      )
        throw new TaskSourceError('Another task update is pending.')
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
      const updated = await this.applyEdit(command, mappingEvent, prepared)
      await this.updateTask(command.workItemId, { pendingEdit: undefined })
      return updated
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
  private async applyEdit(
    command: TaskEdit,
    mappingEvent?: string,
    prepared?: PreparedEdit
  ): Promise<TaskUploadField[]> {
    const { item, remote, statuses } = prepared ?? (await this.prepareEdit(command.workItemId))
    if (command.labels !== undefined && this.source.mappedField !== 'labels')
      throw new TaskSourceError('Label editing is unavailable for this tracker.')
    const changes = taskChanges(command)
    const changesField = (field: string): boolean =>
      changes.some((change) => change.field === field)
    if (changesField('status') || (mappingEvent && changesField('labels')))
      await this.checkMappedStage(command, item, mappingEvent)
    if (changesField('status') && !statuses.includes(command.status!))
      throw new TaskSourceError('Refresh Project List settings and choose an available status.')
    const conflicts = changes.filter(
      ({ baseline, desired, read }) => ![baseline, desired].includes(read(remote))
    )
    if (conflicts.length)
      throw new TaskSourceError(
        `This task changed in ${this.source.label}. ${conflicts.map(({ field }) => taskFieldLabels[field]).join(', ')} also changed in ${this.source.label}.`,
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
    return changes.map((change) => ({
      field: change.field,
      result: missing.includes(change) ? 'uploaded' : 'alreadyUpdated'
    }))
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
    // A stage that changes while its update is sent queues the next update, so it is no conflict.
    const stage =
      (mappingEvent && parseMappingEvent(mappingEvent)?.stage) ||
      getWorkItemLifecycle(latest.timeline, latest.implementationRuns)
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

  private async prepareEdit(id: string): Promise<PreparedEdit> {
    const read = await this.readForEdit(id)
    await this.reconcile(id, read.remote)
    return { ...read, item: await this.requireEditableItem(id) }
  }
  private async readForEdit(
    id: string,
    known: KnownReads = {}
  ): Promise<Omit<PreparedEdit, 'item'>> {
    const { projectId, externalTask } = await this.requireEditableItem(id)
    const { list } = await this.publication.destination(
      projectId,
      externalTask.listId,
      known.accountVerified
    )
    await this.updateTask(id, { touched: true })
    const remote = known.task ?? (await this.client.task(externalTask.id))
    return { remote, statuses: [...(this.source.statuses ?? list.statuses)] }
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
      item.archivedAt ||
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
      unavailable(item, item.archivedAt ? null : this.unavailableNotice)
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
        const known: KnownReads = {}
        let readFailure: unknown
        try {
          if ((await this.client.account()).id !== account.id)
            throw new TaskSourceError(
              `Connected ${this.source.label} identity changed. Reconnect the original account.`
            )
          known.accountVerified = true
          if (scope.workItemId) {
            const item = state.workItems.find(({ id }) => id === scope.workItemId)
            if (!item || !this.linked(item) || item.externalTask.accountId !== account.id)
              throw new TaskSourceError(
                `Task is not connected to this ${this.source.label} account.`
              )
            try {
              known.task = await this.client.task(item.externalTask.id)
              await this.reconcile(item.id, known.task)
            } catch (error) {
              if (!this.rateLimitRetryAt(error)) await this.markUnavailable(item.id)
              throw error
            }
          } else await this.discover(state, account.id, scope.projectId)
        } catch (error) {
          if (!this.rateLimitRetryAt(error)) throw error
          readFailure = error
        }
        await this.pushStatusUpdates(scope, state, known)
        if (readFailure) throw readFailure
        this.refreshError = null
      } catch (error) {
        this.refreshError = userMessage(error, `${this.source.label} refresh failed.`)
        throw error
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
        ({ externalTask, projectId: owner, archivedAt }) =>
          externalTask.accountId === accountId &&
          !archivedAt &&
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
  private async pushStatusUpdates(
    scope: RefreshScope,
    baseline: PersistedAppState,
    known: KnownReads,
    withPullRequests = true
  ): Promise<void> {
    const account = (await this.credentials.read()).account
    if (!account) return
    const state = await this.state()
    // Most stages have nothing to send, so their events are recorded in one save.
    const quietEvents = new Map<string, string>()
    let firstFailure: unknown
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
        !acceptsTaskWrites(item, account.id)
      )
        continue
      const update = await this.pendingUpdate(item, binding, list, withPullRequests)
      if (!update) continue
      const { pendingEdit } = item.externalTask
      const target =
        pendingEdit && !supersededUpdate(pendingEdit, update.event) ? undefined : update.target
      if (!target && !update.newPR) {
        if (!item.externalTask.pendingEdit) quietEvents.set(item.id, update.event)
        continue
      }
      try {
        await this.pushUpdate(
          item,
          { ...update, target },
          baseline.workItems.find(({ id }) => id === item.id)?.externalTask,
          known
        )
      } catch (error) {
        firstFailure ??= error
      }
    }
    if (quietEvents.size) {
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
    if (firstFailure) throw firstFailure
  }
  /** The stage of a Work Item, and the mapped value to set if the tracker does not have it yet. */
  private stageUpdate(
    { externalTask, timeline, implementationRuns }: LinkedItem,
    binding: TaskSourceBinding
  ): Pick<StageUpdate, 'stage' | 'event' | 'target'> {
    const stage = getWorkItemLifecycle(timeline, implementationRuns)
    const mapped = mappedTaskStatus(binding, externalTask.listId, stage)
    const event = `${stage}:${mapped ?? ''}`
    // A failed update of another stage may have arrived, so the task is no longer known to match.
    const current =
      event === externalTask.lastEvent &&
      !failedProgressUpdates(timeline, this.source.vendor, externalTask.id).some(
        ({ payload }) => `${payload.stage}:${payload.nextValue}` !== event
      )
    return { stage, event, target: current ? undefined : mapped }
  }
  /** What the tracker does not know about a Work Item yet, or null if it is up to date. */
  private async pendingUpdate(
    item: LinkedItem,
    binding: TaskSourceBinding,
    list: TaskSourceList,
    withPullRequests: boolean
  ): Promise<StageUpdate | null> {
    const { lastEvent, postedPRs } = item.externalTask
    const update = this.stageUpdate(item, binding)
    const pr = withPullRequests && binding.commentFallback ? await this.pullRequest(item) : null
    const newPR = pr && !postedPRs.includes(pr) ? pr : null
    if (update.event === lastEvent && !update.target && !newPR) return null
    return { ...update, list, newPR }
  }
  private async pushUpdate(
    item: LinkedItem,
    update: StageUpdate,
    confirmed: ExternalTask | undefined,
    known: KnownReads
  ): Promise<void> {
    let firstFailure: unknown
    if (update.target && update.stage !== 'draft') {
      try {
        await this.pushProgressUpdate(
          item,
          { ...update, stage: update.stage, target: update.target },
          confirmed,
          { known }
        )
      } catch (error) {
        firstFailure ??= error
      }
    }
    if (update.newPR && this.client.postPR) {
      try {
        await this.pushPullRequestComment(item, update.newPR)
      } catch (error) {
        firstFailure ??= error
      }
    }
    if (firstFailure) throw firstFailure
  }
  private rateLimitRetryAt(error: unknown): number | null {
    if (error instanceof TaskSourceError && error.retryAt !== null) return error.retryAt
    return this.client.retryAt > Date.now() ? this.client.retryAt : null
  }
  private nextAutoRetryState(
    retryAtMs: number | null,
    isAutoRetry: boolean,
    previous?: 'none' | 'scheduled' | 'attempted'
  ): 'none' | 'scheduled' | 'attempted' {
    if (retryAtMs !== null) {
      if (isAutoRetry || previous === 'attempted') return 'attempted'
      return 'scheduled'
    }
    return isAutoRetry || previous === 'attempted' ? 'attempted' : 'none'
  }
  private resolveWriteError(
    timeline: readonly WorkItemData['timeline'][number][],
    task: ExternalTask,
    hasPendingEdit: boolean,
    explicit?: string | null
  ): string | null {
    if (explicit !== undefined) return explicit
    const unresolved =
      hasPendingEdit || hasUnresolvedUpdateFailure(timeline, this.source.vendor, task.id)
    return unresolved ? task.writeError : null
  }
  private async recordProgressUpdate(
    workItemId: string,
    payload: TaskProgressUpdateEntry['payload'],
    options: {
      entryId?: string
      lastEvent?: string
      clearMatchingPendingEvent?: string
      writeError?: string | null
    } = {}
  ): Promise<TaskProgressUpdateEntry | null> {
    let saved: TaskProgressUpdateEntry | null = null
    await this.updateItem(workItemId, (item) => {
      const { timeline: recorded, entry } = upsertProgressUpdateEntry(
        item.timeline,
        this.source.label,
        payload,
        { entryId: options.entryId }
      )
      saved = entry
      // Once the current stage has arrived, the failures of other stages need no attention.
      const timeline =
        options.lastEvent === undefined
          ? recorded
          : failedProgressUpdates(recorded, this.source.vendor, item.externalTask.id).reduce(
              (entries, { id, payload: failed }) =>
                upsertProgressUpdateEntry(
                  entries,
                  this.source.label,
                  {
                    ...failed,
                    result: 'skipped',
                    reason: 'Work Item stage changed.',
                    retryAt: null,
                    autoRetry: 'none'
                  },
                  { entryId: id }
                ).timeline,
              recorded
            )
      const clearPending =
        options.clearMatchingPendingEvent !== undefined &&
        item.externalTask.pendingEdit?.mappingEvent === options.clearMatchingPendingEvent
      const nextPending = clearPending ? undefined : item.externalTask.pendingEdit
      return {
        ...item,
        timeline,
        externalTask: {
          ...item.externalTask,
          ...(options.lastEvent !== undefined ? { lastEvent: options.lastEvent } : {}),
          pendingEdit: nextPending,
          writeError: this.resolveWriteError(
            timeline,
            item.externalTask,
            Boolean(nextPending),
            options.writeError
          )
        }
      }
    })
    return saved
  }
  private async recordPullRequestComment(
    workItemId: string,
    payload: TaskPullRequestCommentEntry['payload'],
    options: { entryId?: string; postedUrl?: string; writeError?: string | null } = {}
  ): Promise<TaskPullRequestCommentEntry | null> {
    let saved: TaskPullRequestCommentEntry | null = null
    await this.updateItem(workItemId, (item) => {
      const { timeline, entry } = upsertPullRequestCommentEntry(
        item.timeline,
        this.source.label,
        payload,
        { entryId: options.entryId }
      )
      saved = entry
      return {
        ...item,
        timeline,
        externalTask: {
          ...item.externalTask,
          postedPRs: options.postedUrl
            ? [...new Set([...item.externalTask.postedPRs, options.postedUrl])]
            : item.externalTask.postedPRs,
          writeError: this.resolveWriteError(
            timeline,
            item.externalTask,
            Boolean(item.externalTask.pendingEdit),
            options.writeError
          )
        }
      }
    })
    return saved
  }
  private async pushProgressUpdate(
    item: LinkedItem,
    update: Omit<StageUpdate, 'stage' | 'target'> & { stage: TaskSyncEvent; target: string },
    confirmed: ExternalTask | undefined,
    options: { entryId?: string; isAutoRetry?: boolean; known?: KnownReads } = {}
  ): Promise<void> {
    const { stage, event, target, list } = update
    const taskId = item.externalTask.id
    const existing = options.entryId
      ? item.timeline.find(
          (entry): entry is TaskProgressUpdateEntry =>
            entry.id === options.entryId && entry.type === 'task_progress_updated'
        )
      : findFailedProgressUpdate(item.timeline, this.source.vendor, taskId, stage, target)
    const previousValue = existing
      ? existing.payload.previousValue
      : previousMappedValue(this.source.mappedField, list, confirmed ?? item.externalTask)
    const taskRef = taskUpdateReference(item)
    try {
      const read = await this.readForEdit(item.id, options.known)
      const { remote } = read
      // The update of a newer stage must still see what changed remotely, so nothing is saved here.
      let changedStage = false
      await this.updateItem(item.id, (current) => {
        changedStage = getWorkItemLifecycle(current.timeline, current.implementationRuns) !== stage
        return changedStage ? current : reconcileTask(current, remote)
      })
      if (changedStage) return
      const latest = await this.requireEditableItem(item.id)
      const pending = latest.externalTask.pendingEdit
      const superseded = supersededUpdate(pending, event)
      if (hasMappedTarget(this.source.mappedField, list, remote, target)) {
        if (existing) this.clearRetryTimer(existing.id)
        await this.recordProgressUpdate(
          item.id,
          {
            service: this.source.vendor,
            task: taskUpdateReference(latest),
            field: this.source.mappedField,
            stage,
            previousValue,
            nextValue: target,
            result: 'skipped',
            reason: alreadySetReason(this.source.mappedField, target),
            retryAt: null,
            autoRetry: options.isAutoRetry ? 'attempted' : 'none'
          },
          {
            entryId: existing?.id,
            lastEvent: event,
            clearMatchingPendingEvent: superseded ? pending?.mappingEvent : event
          }
        )
        return
      }
      // The answer to the earlier update may have been lost although it arrived.
      const arrived =
        superseded && hasMappedTarget(this.source.mappedField, list, remote, superseded.target)
      const command = this.stageEdit(
        latest,
        remote,
        list,
        target,
        arrived ? latest.externalTask : confirmed
      )
      const prepared = { ...read, item: latest }
      const fields =
        pending && pending.mappingEvent !== event && !superseded
          ? await this.applyEdit(command, event, prepared)
          : await this.runEdit(command, Boolean(pending), event, prepared)
      const updated = fields.some((field) => field.result === 'uploaded')
      if (existing) this.clearRetryTimer(existing.id)
      await this.recordProgressUpdate(
        item.id,
        {
          service: this.source.vendor,
          task: taskUpdateReference(latest),
          field: this.source.mappedField,
          stage,
          previousValue,
          nextValue: target,
          result: updated ? 'sent' : 'skipped',
          reason: updated ? null : alreadySetReason(this.source.mappedField, target),
          retryAt: null,
          autoRetry: options.isAutoRetry ? 'attempted' : 'none'
        },
        { entryId: existing?.id, lastEvent: event, clearMatchingPendingEvent: event }
      )
    } catch (error) {
      const reason = userMessage(error, `${this.source.label} update failed.`)
      const retryAtMs = this.rateLimitRetryAt(error)
      const autoRetry = this.nextAutoRetryState(
        retryAtMs,
        Boolean(options.isAutoRetry),
        existing?.payload.autoRetry
      )
      const entry = await this.recordProgressUpdate(
        item.id,
        {
          service: this.source.vendor,
          task: taskRef,
          field: this.source.mappedField,
          stage,
          previousValue,
          nextValue: target,
          result: 'failed',
          reason,
          retryAt: retryAtMs ? new Date(retryAtMs).toISOString() : null,
          autoRetry
        },
        { entryId: existing?.id, writeError: reason }
      )
      if (autoRetry === 'scheduled' && retryAtMs && entry)
        this.scheduleAutoRetry(item.id, entry.id, retryAtMs)
      throw error
    }
  }
  private async pushPullRequestComment(
    item: LinkedItem,
    pullRequestUrl: string,
    options: { entryId?: string; isAutoRetry?: boolean } = {}
  ): Promise<void> {
    const taskId = item.externalTask.id
    const existing = options.entryId
      ? item.timeline.find(
          (entry): entry is TaskPullRequestCommentEntry =>
            entry.id === options.entryId && entry.type === 'task_pull_request_comment'
        )
      : findUnresolvedComment(item.timeline, this.source.vendor, taskId, pullRequestUrl)
    const taskRef = taskUpdateReference(item)
    if (item.externalTask.postedPRs.includes(pullRequestUrl)) {
      if (existing) {
        this.clearRetryTimer(existing.id)
        if (existing.payload.result !== 'posted') {
          await this.recordPullRequestComment(
            item.id,
            {
              service: this.source.vendor,
              task: taskRef,
              pullRequestUrl,
              result: 'posted',
              reason: null,
              retryAt: null,
              autoRetry: options.isAutoRetry ? 'attempted' : 'none'
            },
            { entryId: existing.id, postedUrl: pullRequestUrl }
          )
        }
      }
      return
    }
    try {
      await this.client.postPR!(taskId, pullRequestUrl)
      if (existing) this.clearRetryTimer(existing.id)
      await this.recordPullRequestComment(
        item.id,
        {
          service: this.source.vendor,
          task: taskRef,
          pullRequestUrl,
          result: 'posted',
          reason: null,
          retryAt: null,
          autoRetry: options.isAutoRetry ? 'attempted' : 'none'
        },
        { entryId: existing?.id, postedUrl: pullRequestUrl }
      )
    } catch (error) {
      const uncertain = error instanceof TaskSourceError && error.sent === 'unknown'
      const reason = userMessage(
        error,
        uncertain ? 'Pull request comment could not be confirmed.' : 'Pull request comment failed.'
      )
      const retryAtMs = uncertain ? null : this.rateLimitRetryAt(error)
      const autoRetry = this.nextAutoRetryState(
        retryAtMs,
        Boolean(options.isAutoRetry),
        existing?.payload.autoRetry
      )
      const entry = await this.recordPullRequestComment(
        item.id,
        {
          service: this.source.vendor,
          task: taskRef,
          pullRequestUrl,
          result: uncertain ? 'not_confirmed' : 'not_posted',
          reason,
          retryAt: retryAtMs ? new Date(retryAtMs).toISOString() : null,
          autoRetry
        },
        { entryId: existing?.id, writeError: reason }
      )
      if (autoRetry === 'scheduled' && retryAtMs && entry)
        this.scheduleAutoRetry(item.id, entry.id, retryAtMs)
      throw error
    }
  }
  private async retryUpdate(
    workItemId: string,
    entryId: string,
    options: { isAutoRetry?: boolean } = {}
  ): Promise<void> {
    const state = await this.state()
    const item = state.workItems.find(({ id }) => id === workItemId)
    if (!item || !this.linked(item)) {
      if (options.isAutoRetry) return
      throw new TaskSourceError('Linked Work Item was not found.')
    }
    const entry = item.timeline.find(
      (candidate) =>
        candidate.id === entryId &&
        isTaskUpdateTimelineEntry(candidate) &&
        candidate.payload.service === this.source.vendor
    )
    if (!entry || !isTaskUpdateTimelineEntry(entry)) {
      if (options.isAutoRetry) return
      throw new TaskSourceError('Task update record was not found for this service.')
    }
    this.clearRetryTimer(entryId)
    if (
      (entry.type === 'task_progress_updated' && entry.payload.result !== 'failed') ||
      (entry.type === 'task_pull_request_comment' && entry.payload.result === 'posted')
    )
      return
    if (options.isAutoRetry && entry.payload.autoRetry !== 'scheduled') return
    if (options.isAutoRetry) {
      if (entry.type === 'task_progress_updated') {
        await this.recordProgressUpdate(
          item.id,
          { ...entry.payload, autoRetry: 'attempted' },
          { entryId }
        )
      } else {
        await this.recordPullRequestComment(
          item.id,
          { ...entry.payload, autoRetry: 'attempted' },
          { entryId }
        )
      }
    }
    const account = (await this.credentials.read()).account
    const binding = this.binding(state, item.projectId)
    const list = binding?.lists.find(({ id }) => id === item.externalTask.listId)
    const preflightFailure =
      !account ||
      !binding ||
      !list ||
      binding.accountId !== account.id ||
      item.externalTask.accountId !== account.id
        ? 'Reconnect the original account and List before retrying.'
        : item.archivedAt ||
            item.externalTask.notice ||
            ['unavailable', 'conflict'].includes(item.externalTask.availability)
          ? `Resolve this task’s ${this.source.label} warning before continuing.`
          : null
    if (preflightFailure) {
      if (options.isAutoRetry) {
        if (entry.type === 'task_progress_updated') {
          await this.recordProgressUpdate(
            item.id,
            {
              ...entry.payload,
              result: 'failed',
              reason: preflightFailure,
              retryAt: null,
              autoRetry: 'attempted'
            },
            { entryId, writeError: preflightFailure }
          )
        } else {
          await this.recordPullRequestComment(
            item.id,
            {
              ...entry.payload,
              result: 'not_posted',
              reason: preflightFailure,
              retryAt: null,
              autoRetry: 'attempted'
            },
            { entryId, writeError: preflightFailure }
          )
        }
        return
      }
      throw new TaskSourceError(preflightFailure)
    }
    if (!binding || !list)
      throw new TaskSourceError('Reconnect the original account and List before retrying.')
    if (entry.type === 'task_progress_updated') {
      const { stage, nextValue } = entry.payload
      const event = `${stage}:${nextValue}`
      const currentStage = getWorkItemLifecycle(item.timeline, item.implementationRuns)
      const currentMapped = mappedTaskStatus(binding, list.id, currentStage)
      if (currentStage !== stage || currentMapped !== nextValue) {
        await this.recordProgressUpdate(
          item.id,
          {
            ...entry.payload,
            result: 'skipped',
            reason: currentStage !== stage ? 'Work Item stage changed.' : 'Status mapping changed.',
            retryAt: null,
            autoRetry: options.isAutoRetry ? 'attempted' : 'none'
          },
          { entryId, clearMatchingPendingEvent: event }
        )
        return
      }
      const pending = item.externalTask.pendingEdit
      const confirmed: ExternalTask =
        pending?.mappingEvent === event
          ? {
              ...item.externalTask,
              status: pending.command.baseline.status,
              labels: pending.command.baseline.labels ?? item.externalTask.labels
            }
          : item.externalTask
      await this.pushProgressUpdate(
        item,
        { list, stage, event, target: nextValue, newPR: null },
        confirmed,
        { entryId, isAutoRetry: options.isAutoRetry }
      )
      return
    }
    if (!this.client.postPR)
      throw new TaskSourceError('Pull request comments are unavailable for this tracker.')
    await this.pushPullRequestComment(item, entry.payload.pullRequestUrl, {
      entryId,
      isAutoRetry: options.isAutoRetry
    })
  }
  private clearRetryTimer(entryId: string): void {
    const existing = this.retryTimers.get(entryId)
    if (!existing) return
    clearTimeout(existing)
    this.retryTimers.delete(entryId)
  }
  private scheduleAutoRetry(workItemId: string, entryId: string, retryAtMs: number): void {
    if (this.closed) return
    this.clearRetryTimer(entryId)
    const delay = Math.min(maxTimerDelayMs, Math.max(0, retryAtMs - Date.now()))
    const timer = setTimeout(() => {
      this.retryTimers.delete(entryId)
      if (this.closed) return
      void this.exclusive(() => this.retryUpdate(workItemId, entryId, { isAutoRetry: true })).catch(
        () => undefined
      )
    }, delay)
    timer.unref?.()
    this.retryTimers.set(entryId, timer)
  }
  private async restoreScheduledRetries(): Promise<void> {
    if (this.closed) return
    const state = await this.state()
    for (const item of state.workItems.filter(this.linked)) {
      for (const entry of item.timeline) {
        if (!isTaskUpdateTimelineEntry(entry) || entry.payload.service !== this.source.vendor)
          continue
        if (entry.payload.autoRetry !== 'scheduled' || !entry.payload.retryAt) continue
        if (entry.type === 'task_progress_updated' && entry.payload.result !== 'failed') continue
        if (entry.type === 'task_pull_request_comment' && entry.payload.result === 'posted')
          continue
        const retryAtMs = Date.parse(entry.payload.retryAt)
        if (Number.isFinite(retryAtMs)) this.scheduleAutoRetry(item.id, entry.id, retryAtMs)
      }
    }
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
    this.unsubscribe()
    for (const timer of this.retryTimers.values()) clearTimeout(timer)
    this.retryTimers.clear()
    await this.queue
  }
}
