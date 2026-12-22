import { userMessage } from '../../UserFacingError.ts'
import {
  taskSourceRequestSchema,
  type TaskSourceReply,
  type TaskSourceRequest,
  type TaskSourceSnapshot
} from '../../../shared/integrations/taskSources/contracts.ts'
import type { TaskEdit } from '../../../shared/integrations/taskSources/metadata.ts'
import type { PublicationPreview } from '../../../shared/integrations/taskSources/publication.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import {
  taskSourceBindingSchema,
  mappedTaskStatus,
  type TaskSourceBinding
} from '../../../shared/integrations/taskSources/externalTask.ts'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle.ts'
import { isConversationTurnActive } from '../../../shared/conversations.ts'
import { isPlanningEstimatePending } from '../../../shared/planning.ts'
import type { PersistenceService, PersistedAppState } from '../../persistence/PersistenceService.ts'
import type { LinkedItem } from './externalTask.ts'
import { assignment, reconcileTask } from './reconcileTask.ts'
import { taskChanges } from './taskChanges.ts'
import {
  taskContent,
  type RemoteTask,
  type TaskSourceClient,
  type TaskSourceCredentials
} from './TaskSourceAdapter.ts'
import type { TaskSourceDescriptor } from './TaskSourceDescriptor.ts'
import { TaskSourceError } from './TaskSourceError.ts'
import { TaskSourcePublication } from './TaskSourcePublication.ts'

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
/**
 * Keeps linked Work Items and the tasks of one tracker in step. Changes run one at a time, and
 * remote values never change accepted scope.
 */
export class TaskSourceService {
  private readonly publication: TaskSourcePublication
  private queue: Promise<unknown> = Promise.resolve()
  private refreshing: Promise<void> | null = null
  private error: string | null = null
  private nextRefreshAt: string | null = null
  private closed = false
  constructor(
    private readonly source: TaskSourceDescriptor,
    private readonly persistence: PersistenceService,
    private readonly credentials: TaskSourceCredentials,
    private readonly client: TaskSourceClient,
    private readonly changed: () => void,
    private readonly pullRequest: (item: WorkItemData) => Promise<string | null>
  ) {
    this.publication = new TaskSourcePublication(source, persistence, credentials, client)
  }

  private linked = (item: WorkItemData): item is LinkedItem =>
    item.externalTask?.vendor === this.source.vendor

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
  async state(): Promise<PersistedAppState> {
    const result = await this.persistence.load()
    if (!result.ok)
      throw new TaskSourceError(
        `Project state could not be loaded. ${this.source.label} changes were stopped.`
      )
    return result.value
  }
  private async change(update: (state: PersistedAppState) => PersistedAppState): Promise<void> {
    if (this.closed)
      throw new TaskSourceError(`${this.source.label} synchronization is shutting down.`)
    const result = await this.persistence.update((state) => ({ ok: true, value: update(state) }))
    if (!result.ok)
      throw new TaskSourceError(
        `${this.source.label} state could not be saved. Refresh before retrying.`
      )
  }
  private async updateItem(
    id: string,
    update: (item: LinkedItem, state: PersistedAppState) => WorkItemData
  ): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === id && this.linked(item) ? update(item, state) : item
      )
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
      error: this.error,
      nextRefreshAt: this.nextRefreshAt
    }
  }
  /** Applies one change and answers with the state after it. */
  apply(operation: () => Promise<void>): Promise<{ ok: true } & TaskSourceSnapshot> {
    return this.exclusive(async () => {
      await operation()
      this.error = null
      return this.snapshot()
    })
  }

  request<Request extends TaskSourceRequest>(
    input: Request
  ): Promise<TaskSourceReply<Request['action']>>
  request(input: unknown): Promise<TaskSourceReply>
  async request(input: unknown): Promise<TaskSourceReply> {
    const parsed = taskSourceRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid task source request.' }
    try {
      return await this.answer(parsed.data)
    } catch (error) {
      return { ok: false, error: userMessage(error, 'Task source operation failed.') }
    }
  }

  private async answer(command: TaskSourceRequest): Promise<TaskSourceReply> {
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
        statuses: list.statuses.map(({ status }) => status),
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
    const account = (await this.credentials.read()).account
    const binding = command.binding
    if (binding && binding.vendor !== this.source.vendor)
      throw new TaskSourceError('Task source vendor mismatch.')
    if (binding && (!account || (await this.client.account()).id !== account.id))
      throw new TaskSourceError(
        `Reconnect the original ${this.source.label} identity before saving the destination.`
      )
    if (binding && account?.id !== binding.accountId)
      throw new TaskSourceError(
        `Refresh the connected ${this.source.label} account before saving settings.`
      )
    if (binding) {
      const lists: TaskSourceBinding['lists'] = []
      for (const list of binding.lists) {
        const current = await this.client.list(list.id)
        const statuses = current.statuses.map(({ status }) => status)
        if (Object.values(list.mappings).some((status) => !statuses.includes(status!)))
          throw new TaskSourceError(
            'A configured status no longer exists. Refresh Lists before saving.'
          )
        lists.push({ ...list, name: current.name, statuses })
      }
      binding.lists = lists
    }
    await this.change((state) => {
      if (!state.projects.some(({ id }) => id === command.projectId))
        throw new TaskSourceError('Project was not found.')
      if (
        !command.reviewedLinkedChanges &&
        state.workItems.some(
          (item) =>
            item.projectId === command.projectId &&
            this.linked(item) &&
            (binding?.accountId !== item.externalTask.accountId ||
              !binding.lists.some((list) => list.id === item.externalTask!.listId))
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
  private async resolve(command: Extract<TaskSourceRequest, { action: 'resolve' }>): Promise<void> {
    const item = (await this.state()).workItems.find(({ id }) => id === command.workItemId)
    if (!item || !this.linked(item)) throw new TaskSourceError('Linked Work Item was not found.')
    if (command.resolution === 'keep') {
      if (item.externalTask.availability === 'conflict')
        throw new TaskSourceError(
          'Choose a Project through the routing controls before keeping this task.'
        )
      const binding = (await this.state()).projects.find(({ id }) => id === item.projectId)?.[
        this.source.bindingKey
      ]
      const account = (await this.credentials.read()).account
      if (
        binding?.accountId !== item.externalTask.accountId ||
        account?.id !== item.externalTask.accountId ||
        !binding.lists.some(({ id }) => id === item.externalTask.listId)
      )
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
      const target = state.projects.find(({ id }) => id === command.projectId)?.[
        this.source.bindingKey
      ]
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
      const candidates = state.projects
        .filter(
          (project) =>
            project[this.source.bindingKey]?.accountId === item.externalTask.accountId &&
            project[this.source.bindingKey]!.lists.some(({ id }) =>
              item.externalTask.listIds.includes(id)
            )
        )
        .map(({ id }) => id)
        .sort()
        .join(',')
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
      await this.updateItem(command.workItemId, (item) => ({
        ...item,
        externalTask: { ...item.externalTask, pendingEdit: undefined }
      }))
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
    const changes = taskChanges(command, remote)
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
      ? await this.client.update(
          item.externalTask.id,
          Object.assign({}, ...missing.map(({ body }) => body))
        )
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
    const binding = state.projects.find(({ id }) => id === item.projectId)?.[this.source.bindingKey]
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
    const { selected } = await this.publication.destination(
      item.projectId,
      item.externalTask.listId
    )
    await this.updateItem(item.id, (current) => ({
      ...current,
      externalTask: { ...current.externalTask, touched: true }
    }))
    const remote = await this.client.task(item.externalTask.id)
    await this.reconcile(item.id, remote)
    await this.requireEditableItem(item.id)
    return { item, remote, statuses: [...(this.source.statuses ?? selected!.statuses)] }
  }
  private async requireEditableItem(id: string): Promise<LinkedItem> {
    const state = await this.state()
    const item = state.workItems.find((item) => item.id === id)
    const account = (await this.credentials.read()).account
    if (!item || !this.linked(item)) throw new TaskSourceError('Linked Work Item was not found.')
    const binding = state.projects.find(({ id }) => id === item.projectId)?.[this.source.bindingKey]
    if (
      !binding ||
      binding.accountId !== item.externalTask.accountId ||
      account?.id !== item.externalTask.accountId ||
      !binding.lists.some(({ id }) => id === item.externalTask.listId)
    )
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
      try {
        if ((await this.client.account()).id !== item.externalTask.accountId)
          throw new TaskSourceError('Reconnect the original tracker account before execution.')
        await this.reconcile(id, await this.client.task(item.externalTask.id))
      } catch (error) {
        await this.markUnavailable(id)
        throw error
      }
      await this.requireEditableItem(id)
      await this.updateItem(id, (current) => ({
        ...current,
        externalTask: { ...current.externalTask, touched: true }
      }))
    })
  }
  private async reconcile(id: string, task: RemoteTask): Promise<void> {
    await this.updateItem(id, (item) => reconcileTask(item, task))
  }
  private async markUnavailable(id: string): Promise<void> {
    await this.updateItem(id, (item) => ({
      ...item,
      externalTask: {
        ...item.externalTask,
        availability: 'unavailable',
        notice: item.externalTask.archived ? null : this.unavailableNotice
      }
    }))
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
        this.error = null
      } catch (error) {
        this.error = userMessage(error, `${this.source.label} refresh failed.`)
        throw error
      } finally {
        this.nextRefreshAt =
          this.client.retryAt > Date.now() ? new Date(this.client.retryAt).toISOString() : null
        this.changed()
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
  private async discover(
    state: PersistedAppState,
    accountId: number,
    projectId?: string
  ): Promise<void> {
    const projects = state.projects.filter(
      (project) => project[this.source.bindingKey]?.accountId === accountId
    )
    const lists = [
      ...new Set(
        projects.flatMap((project) => project[this.source.bindingKey]!.lists.map(({ id }) => id))
      )
    ]
    if (!lists.length) return
    const tasks = await this.client.assigned(lists, accountId)
    const remote = new Map<string, RemoteTask>()
    const unavailable = new Set<string>()
    let failure: unknown
    for (const item of state.workItems.filter(this.linked)) {
      const binding = projects.find(({ id }) => id === item.projectId)?.[this.source.bindingKey]
      if (
        item.externalTask.accountId !== accountId ||
        item.externalTask.archived ||
        (projectId && item.projectId !== projectId) ||
        !binding?.lists.some(({ id }) => id === item.externalTask.listId)
      )
        continue
      const discovered = tasks.get(item.externalTask.id)
      if (discovered) remote.set(item.id, discovered.task)
      else {
        try {
          remote.set(item.id, await this.client.task(item.externalTask.id))
        } catch (error) {
          unavailable.add(item.id)
          failure = error
          if (this.client.retryAt > Date.now()) break
        }
      }
    }
    const routes = (listIds: string[]): string[] =>
      projects
        .filter((project) =>
          project[this.source.bindingKey]!.lists.some(({ id }) => listIds.includes(id))
        )
        .map(({ id }) => id)
    await this.change((current) => {
      const workItems: WorkItemData[] = []
      for (const original of current.workItems) {
        if (!this.linked(original)) {
          workItems.push(original)
          continue
        }
        let item = original
        const discovered = tasks.get(item.externalTask.id)
        if (discovered && item.externalTask.accountId !== accountId) {
          workItems.push({
            ...item,
            externalTask: {
              ...item.externalTask,
              availability: 'unavailable',
              notice: `This task is already linked through another ${this.source.label} account. Reconnect its original account to continue.`
            }
          })
          continue
        }
        const task = remote.get(item.id)
        if (unavailable.has(item.id)) {
          workItems.push({
            ...item,
            externalTask: {
              ...item.externalTask,
              availability: 'unavailable',
              notice: this.unavailableNotice
            }
          })
          continue
        }
        if (!task) {
          workItems.push(item)
          continue
        }
        if (discovered) {
          const targets = routes(discovered.listIds)
          const choice = `${targets.sort().join(',')}:${item.projectId}`
          const conflict =
            (targets.length > 1 && item.externalTask.keptRoute !== choice) ||
            !targets.includes(item.projectId)
          item = {
            ...item,
            externalTask: {
              ...item.externalTask,
              listIds: discovered.listIds,
              availability: conflict ? 'conflict' : 'assigned',
              notice: conflict
                ? 'This task belongs to Lists feeding multiple Projects. Choose its Project.'
                : null
            }
          }
        }
        const reconciled = reconcileTask(item, task)
        const leftLists =
          this.source.findsAssignedTasks &&
          !discovered &&
          task.assignees.some(({ id }) => id === accountId)
        workItems.push(
          leftLists
            ? {
                ...reconciled,
                externalTask: {
                  ...reconciled.externalTask,
                  availability: 'unavailable',
                  notice:
                    'This assigned task is no longer in the selected Lists. Restore its List membership or archive it locally.'
                }
              }
            : reconciled
        )
      }
      return { ...current, workItems }
    })
    if (failure) throw failure
  }
  /** Sends mapped stage changes and pull request links of linked Work Items to the tracker. */
  private async pushStatusUpdates(scope: RefreshScope, baseline: PersistedAppState): Promise<void> {
    const account = (await this.credentials.read()).account
    if (!account) return
    const state = await this.state()
    const quietEvents = new Map<string, string>()
    for (const item of state.workItems.filter(this.linked)) {
      if (
        (scope.projectId && item.projectId !== scope.projectId) ||
        (scope.workItemId && item.id !== scope.workItemId)
      )
        continue
      const task = item.externalTask
      const binding = state.projects.find(({ id }) => id === item.projectId)?.[
        this.source.bindingKey
      ]
      if (
        !binding ||
        binding.accountId !== account.id ||
        task.accountId !== account.id ||
        task.archived ||
        task.pendingEdit ||
        task.notice ||
        ['unavailable', 'conflict'].includes(task.availability)
      )
        continue
      const list = binding.lists.find(({ id }) => id === task.listId)
      if (!list) continue
      const stage = getWorkItemLifecycle(item.timeline, item.implementationRuns)
      const target = mappedTaskStatus(binding, task.listId, stage)
      const event = `${stage}:${target ?? ''}`
      const pr = binding.commentFallback ? await this.pullRequest(item) : null
      if (event === task.lastEvent && (!pr || task.postedPRs.includes(pr))) continue
      if (!target && (!pr || task.postedPRs.includes(pr))) {
        quietEvents.set(item.id, event)
        continue
      }
      try {
        const remote = await this.client.task(task.id)
        await this.reconcile(item.id, remote)
        await this.requireEditableItem(item.id)
        const latest = (await this.state()).workItems.find(({ id }) => id === item.id)
        if (!latest || getWorkItemLifecycle(latest.timeline, latest.implementationRuns) !== stage)
          continue
        if (target && event !== task.lastEvent) {
          if (!list.statuses.includes(target))
            throw new TaskSourceError(
              `Mapped ${this.source.label} status is no longer available. Refresh List settings.`
            )
          const confirmed = baseline.workItems.find(
            (previous) => previous.id === item.id
          )?.externalTask
          if (
            !confirmed ||
            confirmed.id !== task.id ||
            confirmed.accountId !== task.accountId ||
            confirmed.listId !== task.listId
          )
            throw new TaskSourceError(
              'Review the changed task association before applying a status mapping.'
            )
          await this.edit(
            {
              action: 'edit',
              workItemId: item.id,
              association: { taskId: task.id, accountId: task.accountId, listId: task.listId },
              baseline: {
                name: remote.name,
                description: taskContent(remote).description,
                status: confirmed.status,
                ...(this.source.mappedField === 'labels' ? { labels: confirmed.labels ?? [] } : {})
              },
              name: remote.name,
              description: taskContent(remote).description,
              ...(this.source.mappedField === 'labels'
                ? {
                    labels: [
                      ...(confirmed.labels ?? []).filter(
                        (label) => !Object.values(list.mappings).includes(label)
                      ),
                      target
                    ]
                  }
                : { status: target })
            },
            false,
            event
          )
        }
        if (pr && !task.postedPRs.includes(pr)) await this.client.postPR(task.id, pr)
        await this.updateItem(item.id, (current) => ({
          ...current,
          externalTask: {
            ...current.externalTask,
            lastEvent: event,
            postedPRs: pr
              ? [...new Set([...current.externalTask.postedPRs, pr])]
              : current.externalTask.postedPRs,
            writeError: null
          }
        }))
      } catch (error) {
        await this.updateItem(item.id, (current) => ({
          ...current,
          externalTask: {
            ...current.externalTask,
            writeError: userMessage(error, `${this.source.label} update failed.`)
          }
        }))
        throw error
      }
    }
    if (quietEvents.size)
      await this.change((current) => ({
        ...current,
        workItems: current.workItems.map((item) =>
          item.externalTask && quietEvents.has(item.id)
            ? {
                ...item,
                externalTask: {
                  ...item.externalTask,
                  lastEvent: quietEvents.get(item.id)!,
                  writeError: null
                }
              }
            : item
        )
      }))
  }
  async close(): Promise<void> {
    this.closed = true
    await this.queue
  }
}
