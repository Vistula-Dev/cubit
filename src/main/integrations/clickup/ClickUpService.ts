import type {
  TaskSourceClient,
  TaskSourceCredentials,
  TaskSourceVendor
} from './TaskSourceAdapter.ts'
import {
  clickUpRequestSchema,
  type ClickUpReply,
  type ClickUpRequest
} from '../../../shared/integrations/clickup/contracts.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import {
  taskSourceBindingSchema,
  mappedTaskStatus,
  type ExternalTask,
  type TaskSourceBinding
} from '../../../shared/taskSources.ts'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle.ts'
import { isConversationTurnActive } from '../../../shared/conversations.ts'
import { isPlanningEstimatePending } from '../../../shared/planning.ts'
import type { PersistenceService, PersistedAppState } from '../../persistence/PersistenceService.ts'
import { taskContent, type RemoteTask } from './ClickUpClient.ts'
import { ClickUpError } from './ClickUpError.ts'
import { ClickUpPublication } from './ClickUpPublication.ts'
import { ClickUpDelivery } from './ClickUpDelivery.ts'
import { clickUpPriorities } from '../../../shared/integrations/clickup/metadata.ts'
import { remoteFields } from './externalTask.ts'
import { clickUpDate } from '../../../shared/integrations/clickup/date.ts'

type LinkedItem = WorkItemData & { externalTask: ExternalTask }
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
function assignment(task: RemoteTask): string {
  return task.assignees
    .map(({ id }) => id)
    .sort((a, b) => a - b)
    .join(',')
}

function reconcileTask(item: LinkedItem, task: RemoteTask): WorkItemData | null {
  const assigned = task.assignees.some(({ id }) => id === item.externalTask.accountId)
  const acknowledged = item.externalTask.keptAssignment === assignment(task)
  const description = taskContent(task).description
  const baseline =
    item.externalTask.pendingScope?.baseline ??
    item.externalTask.confirmedDescription ??
    item.description
  const changedScope = description !== baseline
  const moved =
    task.list.id !== item.externalTask.listId && !item.externalTask.listIds.includes(task.list.id)
  return {
    ...item,
    name: task.name,
    externalTask: {
      ...item.externalTask,
      ...remoteFields(task),
      ...(task.url ? { url: task.url } : {}),
      confirmedDescription: description,
      pendingScope: changedScope
        ? {
            baseline,
            content: description,
            acceptedRevisionId: item.executionInput?.specificationRevisionId ?? null,
            detectedAt:
              item.externalTask.pendingScope?.content === description
                ? item.externalTask.pendingScope.detectedAt
                : new Date().toISOString()
          }
        : undefined,
      availability:
        moved || item.externalTask.availability === 'conflict'
          ? 'conflict'
          : assigned
            ? 'assigned'
            : 'unassigned',
      keptAssignment: assigned ? null : acknowledged ? assignment(task) : null,
      notice: moved
        ? 'This task moved to another List. Review the destination before continuing.'
        : item.externalTask.availability === 'conflict'
          ? item.externalTask.notice
          : assigned || acknowledged || item.externalTask.archived
            ? null
            : 'This task is no longer assigned to you. Keep working or stop and archive locally.'
    }
  }
}

export class ClickUpService {
  private readonly publication: ClickUpPublication
  private readonly delivery: ClickUpDelivery | null
  private queue: Promise<unknown> = Promise.resolve()
  private refreshing: Promise<void> | null = null
  private error: string | null = null
  private nextRefreshAt: string | null = null
  private closed = false
  constructor(
    private readonly persistence: PersistenceService,
    private readonly credentials: TaskSourceCredentials,
    private readonly client: TaskSourceClient,
    private readonly changed: () => void = () => {},
    private readonly pullRequest: (item: WorkItemData) => Promise<string | null> = async () => null,
    private readonly vendor: TaskSourceVendor = 'clickup'
  ) {
    this.publication = new ClickUpPublication(persistence, credentials, client, vendor)
    this.delivery =
      vendor === 'clickup'
        ? new ClickUpDelivery(persistence, credentials, client, pullRequest, (command) =>
            this.edit(command)
          )
        : null
  }

  private get bindingKey(): 'taskSource' | 'githubIssuesSource' {
    return this.vendor === 'clickup' ? 'taskSource' : 'githubIssuesSource'
  }
  private get publicationKey(): 'clickUpPublication' | 'githubIssuePublication' {
    return this.vendor === 'clickup' ? 'clickUpPublication' : 'githubIssuePublication'
  }
  private deliveryOnly(): ClickUpDelivery {
    if (!this.delivery) throw new ClickUpError('This action is available only for ClickUp.')
    return this.delivery
  }
  private linked = (item: WorkItemData): item is LinkedItem =>
    item.externalTask?.vendor === this.vendor

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => {
      if (this.closed) throw new ClickUpError('ClickUp synchronization is shutting down.')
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
      throw new ClickUpError('Project state could not be loaded. ClickUp changes were stopped.')
    return result.value
  }
  private async change(update: (state: PersistedAppState) => PersistedAppState): Promise<void> {
    if (this.closed) throw new ClickUpError('ClickUp synchronization is shutting down.')
    const result = await this.persistence.update((state) => ({ ok: true, value: update(state) }))
    if (!result.ok)
      throw new ClickUpError('ClickUp state could not be saved. Refresh before retrying.')
  }
  private async updateItem(
    id: string,
    update: (item: LinkedItem, state: PersistedAppState) => WorkItemData | null
  ): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.flatMap((item) => {
        if (item.id !== id || !this.linked(item)) return [item]
        const next = update(item, state)
        return next ? [next] : []
      })
    }))
  }
  private async snapshot(
    lists?: Extract<ClickUpReply, { ok: true }>['lists'],
    extra: Partial<
      Pick<
        Extract<ClickUpReply, { ok: true }>,
        'publicationPreviews' | 'linkPreview' | 'taskOptions' | 'deliveryPreview'
      >
    > = {}
  ): Promise<ClickUpReply> {
    const state = await this.state()
    return {
      ok: true,
      account: (await this.credentials.read()).account,
      projects: state.projects.map((project) => ({
        id: project.id,
        name: project.name,
        binding: project[this.bindingKey] ?? null
      })),
      items: state.workItems.filter(this.linked).map((item) => ({
        id: item.id,
        projectId: item.projectId,
        name: item.name,
        description: item.externalTask.confirmedDescription ?? item.description,
        task: item.externalTask
      })),
      lists,
      publications: state.workItems.flatMap((item) =>
        item[this.publicationKey]
          ? [{ workItemId: item.id, outcome: item[this.publicationKey]! }]
          : []
      ),
      localItems: state.workItems
        .filter((item) => !item.externalTask)
        .map(({ id, projectId, name }) => ({ id, projectId, name })),
      history: state.workItems.flatMap((item) =>
        (item.taskSourceHistory ?? [])
          .filter((task) => task.vendor === this.vendor)
          .map((task) => ({ workItemId: item.id, task }))
      ),
      error: this.error,
      nextRefreshAt: this.nextRefreshAt,
      ...extra
    }
  }
  async request(input: unknown): Promise<ClickUpReply> {
    const parsed = clickUpRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid task source request.' }
    try {
      if (parsed.data.action === 'state') return await this.snapshot()
      if (parsed.data.action === 'refresh') {
        await this.refresh(parsed.data)
        return await this.snapshot()
      }
      return await this.exclusive(async () => {
        const command = parsed.data
        switch (command.action) {
          case 'taskOptions': {
            const item = await this.editable(command.workItemId)
            return this.snapshot(undefined, {
              taskOptions: await this.client.taskOptions(
                item.externalTask.id,
                item.externalTask.listId
              )
            })
          }
          case 'previewPublish':
            return this.snapshot(undefined, {
              publicationPreviews: await this.publication.preview(
                command.projectId,
                command.listId,
                command.workItemIds,
                command.parentId
              )
            })
          case 'publish':
            await this.publication.publish(command.previews)
            for (const projectId of new Set(command.previews.map(({ projectId }) => projectId)))
              // Edge outcomes are persisted per edge; missing edges stay retryable.
              await this.delivery?.publishDependencies(projectId).catch(() => undefined)
            break
          case 'publishDependencies':
            await this.deliveryOnly().publishDependencies(command.projectId)
            break
          case 'previewDelivery':
            return this.snapshot(undefined, {
              deliveryPreview: await this.deliveryOnly().previewDelivery(
                command.workItemId,
                command.status
              )
            })
          case 'publishDelivery':
            await this.deliveryOnly().publishDelivery(command.preview)
            break
          case 'resolveScope':
            await this.deliveryOnly().resolveScope(
              command.workItemId,
              command.detectedAt,
              command.resolution
            )
            break
          case 'reconcilePublication':
            await this.publication.reconcile(command.workItemId, command.taskId)
            break
          case 'previewLink':
            return this.snapshot(undefined, {
              linkPreview: await this.publication.previewLink(
                command.projectId,
                command.taskId,
                command.workItemId
              )
            })
          case 'link':
            await this.publication.link(command.preview)
            break
          case 'unlink':
            await this.publication.unlink(command.workItemId)
            break
          case 'connect': {
            const account = await this.client.account(command.token)
            await this.credentials.save(command.token, account)
            break
          }
          case 'disconnect':
            await this.credentials.save(null, null)
            break
          case 'lists': {
            const lists: TaskSourceBinding['lists'] = []
            for (const id of [...new Set(command.ids)]) {
              const list = await this.client.list(id)
              lists.push({
                id: list.id,
                name: list.name,
                statuses: list.statuses.map(({ status }) => status),
                mappings: {}
              })
            }
            return this.snapshot(lists)
          }
          case 'bind':
            await this.bind(command)
            break
          case 'resolve':
            await this.resolve(command)
            break
          case 'route':
            await this.route(command)
            break
          case 'edit':
            await this.edit(command)
            break
          case 'retryEdit': {
            const item = (await this.state()).workItems.find(({ id }) => id === command.workItemId)
            if (!item?.externalTask?.pendingEdit)
              throw new ClickUpError('No approved pending edit exists.')
            await this.edit(
              item.externalTask.pendingEdit.command,
              true,
              item.externalTask.pendingEdit.mappingEvent
            )
            break
          }
          case 'discardEdit':
            await this.updateItem(command.workItemId, (item) => ({
              ...item,
              externalTask: {
                ...item.externalTask,
                lastEvent:
                  item.externalTask.pendingEdit?.mappingEvent ?? item.externalTask.lastEvent,
                pendingEdit: undefined,
                writeError: null
              }
            }))
            break
        }
        this.error = null
        this.changed()
        return this.snapshot()
      })
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
                .slice(0, 500)
                .replaceAll('ClickUp', this.vendor === 'github' ? 'GitHub Issues' : 'ClickUp')
            : 'Task source operation failed.'
      }
    }
  }
  private async bind(command: Extract<ClickUpRequest, { action: 'bind' }>): Promise<void> {
    const account = (await this.credentials.read()).account
    const binding = command.binding
    if (binding && binding.vendor !== this.vendor)
      throw new ClickUpError('Task source vendor mismatch.')
    if (binding && (!account || (await this.client.account()).id !== account.id))
      throw new ClickUpError(
        'Reconnect the original ClickUp identity before saving the destination.'
      )
    if (binding && account?.id !== binding.accountId)
      throw new ClickUpError('Refresh the connected ClickUp account before saving settings.')
    if (binding) {
      const lists: TaskSourceBinding['lists'] = []
      for (const list of binding.lists) {
        const current = await this.client.list(list.id)
        const statuses = current.statuses.map(({ status }) => status)
        if (Object.values(list.mappings).some((status) => !statuses.includes(status!)))
          throw new ClickUpError(
            'A configured status no longer exists. Refresh Lists before saving.'
          )
        lists.push({ ...list, name: current.name, statuses })
      }
      binding.lists = lists
    }
    await this.change((state) => {
      if (!state.projects.some(({ id }) => id === command.projectId))
        throw new ClickUpError('Project was not found.')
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
        throw new ClickUpError(
          'Review the linked Work Items before disconnecting or changing their destination.'
        )
      if (
        binding &&
        state.projects.some(
          (project) =>
            project.id !== command.projectId &&
            project[this.bindingKey]?.accountId === binding.accountId &&
            project[this.bindingKey]!.lists.some((list) =>
              binding.lists.some(({ id }) => id === list.id)
            )
        )
      )
        throw new ClickUpError('A selected List already feeds another Project.')
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === command.projectId
            ? {
                ...project,
                [this.bindingKey]: binding ? taskSourceBindingSchema.parse(binding) : null
              }
            : project
        )
      }
    })
  }
  private async resolve(command: Extract<ClickUpRequest, { action: 'resolve' }>): Promise<void> {
    const item = (await this.state()).workItems.find(({ id }) => id === command.workItemId)
    if (!item || !this.linked(item)) throw new ClickUpError('Linked Work Item was not found.')
    if (command.resolution === 'keep') {
      if (item.externalTask.availability === 'conflict')
        throw new ClickUpError(
          'Choose a Project through the routing controls before keeping this task.'
        )
      const binding = (await this.state()).projects.find(({ id }) => id === item.projectId)?.[
        this.bindingKey
      ]
      const account = (await this.credentials.read()).account
      if (
        binding?.accountId !== item.externalTask.accountId ||
        account?.id !== item.externalTask.accountId ||
        !binding.lists.some(({ id }) => id === item.externalTask.listId)
      )
        throw new ClickUpError(
          'Reconnect this task’s original ClickUp account, Project, and List first.'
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
          throw new ClickUpError('Stop the active agent before archiving this Work Item.')
        return {
          ...current,
          externalTask: { ...current.externalTask, archived: true, notice: null }
        }
      })
    }
  }
  private async route(command: Extract<ClickUpRequest, { action: 'route' }>): Promise<void> {
    await this.updateItem(command.workItemId, (item, state) => {
      const target = state.projects.find(({ id }) => id === command.projectId)?.[this.bindingKey]
      const list = target?.lists.find(({ id }) => item.externalTask.listIds.includes(id))
      if (
        item.externalTask.availability !== 'conflict' ||
        !list ||
        !target ||
        target.accountId !== item.externalTask.accountId
      )
        throw new ClickUpError('Choose a Project whose selected Lists contain this task.')
      if (item.projectId !== command.projectId && hasTaskProgress(item, state))
        throw new ClickUpError(
          'A progressed Work Item cannot change Projects. Keep its current Project or remove the overlapping List selection.'
        )
      const candidates = state.projects
        .filter(
          (project) =>
            project[this.bindingKey]?.accountId === item.externalTask.accountId &&
            project[this.bindingKey]!.lists.some(({ id }) => item.externalTask.listIds.includes(id))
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
  private async edit(
    command: Extract<ClickUpRequest, { action: 'edit' }>,
    retry = false,
    mappingEvent?: string
  ): Promise<void> {
    await this.updateItem(command.workItemId, (item) => {
      if (
        command.association.taskId !== item.externalTask.id ||
        command.association.accountId !== item.externalTask.accountId ||
        command.association.listId !== item.externalTask.listId
      )
        throw new ClickUpError('The reviewed ClickUp association changed. Review this edit again.')
      if (item.externalTask.pendingEdit && !retry)
        throw new ClickUpError('Resolve or discard the existing approved edit first.')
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
            state: error instanceof ClickUpError ? error.code : 'failed',
            error: error instanceof Error ? error.message.slice(0, 500) : 'ClickUp edit failed.'
          }
        }
      }))
      throw error
    }
  }
  private async applyEdit(
    command: Extract<ClickUpRequest, { action: 'edit' }>,
    mappingEvent?: string
  ): Promise<void> {
    const { item, remote, statuses } = await this.prepareEdit(command.workItemId)
    if (command.labels !== undefined && this.vendor !== 'github')
      throw new ClickUpError('Label editing is unavailable for this tracker.')
    const content = taskContent(remote)
    const titleChanged = command.name !== command.baseline.name
    const scopeChanged = command.description !== command.baseline.description
    const statusChanged = command.status !== undefined && command.status !== command.baseline.status
    const priority = command.priority == null ? null : clickUpPriorities[command.priority - 1]
    const sameIds = (left: number[] | undefined, right: number[] | undefined): boolean =>
      JSON.stringify([...(left ?? [])].sort((a, b) => a - b)) ===
      JSON.stringify([...(right ?? [])].sort((a, b) => a - b))
    const remoteIds = remote.assignees.map(({ id }) => id)
    const priorityChanged =
      command.priority !== undefined && priority !== (command.baseline.priority ?? null)
    const assigneesChanged =
      command.assigneeIds !== undefined &&
      !sameIds(command.assigneeIds, command.baseline.assigneeIds)
    const labelsChanged =
      command.labels !== undefined &&
      JSON.stringify([...command.labels].sort()) !==
        JSON.stringify([...(command.baseline.labels ?? [])].sort())
    const sameLabels = (left: string[] | undefined, right: string[] | undefined): boolean =>
      JSON.stringify([...(left ?? [])].sort()) === JSON.stringify([...(right ?? [])].sort())
    const dueDate = clickUpDate(command.dueDate)
    const dueDateChanged =
      command.dueDate !== undefined && dueDate !== clickUpDate(command.baseline.dueDate)
    if (statusChanged || (mappingEvent && labelsChanged)) {
      const state = await this.state()
      const latest = state.workItems.find(({ id }) => id === item.id)
      if (!latest) throw new ClickUpError('Linked Work Item was not found.')
      const binding = state.projects.find(({ id }) => id === item.projectId)?.[this.bindingKey]
      const stage = getWorkItemLifecycle(latest.timeline, latest.implementationRuns)
      const mapped = mappedTaskStatus(binding, item.externalTask.listId, stage)
      if (
        mappingEvent &&
        (mappingEvent !== `${stage}:${mapped ?? ''}` ||
          (this.vendor === 'github'
            ? !command.labels?.includes(mapped ?? '')
            : command.status !== mapped))
      )
        throw new ClickUpError(
          'Status mapping changed. Discard this pending command and review the mapping.',
          'conflict'
        )
      if (
        this.vendor === 'clickup' &&
        !mappingEvent &&
        mappedTaskStatus(
          binding,
          item.externalTask.listId,
          getWorkItemLifecycle(latest.timeline, latest.implementationRuns)
        )
      )
        throw new ClickUpError(
          'ClickUp status is controlled by the mapping for the current Cubit stage.'
        )
      if (
        statusChanged &&
        !(this.vendor === 'github' ? ['open', 'closed'] : statuses).includes(command.status!)
      )
        throw new ClickUpError('Refresh Project List settings and choose an available status.')
    }
    if (
      (labelsChanged &&
        !sameLabels(remote.labels, command.baseline.labels) &&
        !sameLabels(remote.labels, command.labels)) ||
      (titleChanged && content.name !== command.baseline.name && content.name !== command.name) ||
      (scopeChanged &&
        content.description !== command.baseline.description &&
        content.description !== command.description) ||
      (statusChanged &&
        remote.status.status !== command.baseline.status &&
        remote.status.status !== command.status) ||
      (priorityChanged &&
        remote.priority?.priority !== (command.baseline.priority ?? undefined) &&
        (remote.priority?.priority ?? null) !== priority) ||
      (assigneesChanged &&
        !sameIds(remoteIds, command.baseline.assigneeIds) &&
        !sameIds(remoteIds, command.assigneeIds)) ||
      (dueDateChanged &&
        clickUpDate(remote.due_date) !== clickUpDate(command.baseline.dueDate) &&
        clickUpDate(remote.due_date) !== dueDate)
    ) {
      throw new ClickUpError(
        'This task changed in ClickUp. Your draft is retained; reload the current content before saving.',
        'conflict'
      )
    }
    const body = {
      ...(labelsChanged && !sameLabels(remote.labels, command.labels)
        ? { labels: command.labels }
        : {}),
      ...(dueDateChanged && clickUpDate(remote.due_date) !== dueDate
        ? { due_date: command.dueDate, due_date_time: false }
        : {}),
      ...(titleChanged && command.name !== content.name ? { name: command.name } : {}),
      ...(scopeChanged && command.description !== content.description
        ? { markdown_content: command.description }
        : {}),
      ...(statusChanged && command.status !== remote.status.status
        ? { status: command.status }
        : {}),
      ...(priorityChanged && (remote.priority?.priority ?? null) !== priority
        ? { priority: command.priority }
        : {}),
      ...(assigneesChanged && !sameIds(remoteIds, command.assigneeIds)
        ? {
            assignees: {
              add: command.assigneeIds!.filter((id) => !remoteIds.includes(id)),
              rem: remoteIds.filter((id) => !command.assigneeIds!.includes(id))
            }
          }
        : {})
    }
    const updated = Object.keys(body).length
      ? await this.client.update(item.externalTask.id, body)
      : remote
    await this.reconcile(item.id, updated)
    const saved = taskContent(updated)
    if (
      (labelsChanged && !sameLabels(updated.labels, command.labels)) ||
      (titleChanged && saved.name !== command.name) ||
      (scopeChanged && saved.description !== command.description) ||
      (statusChanged && updated.status.status !== command.status) ||
      (priorityChanged && (updated.priority?.priority ?? null) !== priority) ||
      (dueDateChanged && clickUpDate(updated.due_date) !== dueDate) ||
      (assigneesChanged &&
        !sameIds(
          updated.assignees.map(({ id }) => id),
          command.assigneeIds
        ))
    )
      throw new ClickUpError(
        'ClickUp saved different content. Inspect the refreshed task before retrying; your draft was retained.',
        'conflict'
      )
  }
  private async prepareEdit(
    id: string
  ): Promise<{ item: LinkedItem; remote: RemoteTask; statuses: string[] }> {
    const item = await this.editable(id)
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
    await this.editable(item.id)
    return { item, remote, statuses: selected!.statuses }
  }
  private async editable(id: string): Promise<LinkedItem> {
    const state = await this.state()
    const item = state.workItems.find((item) => item.id === id)
    const account = (await this.credentials.read()).account
    if (!item || !this.linked(item)) throw new ClickUpError('Linked Work Item was not found.')
    const binding = state.projects.find(({ id }) => id === item.projectId)?.[this.bindingKey]
    if (
      !binding ||
      binding.accountId !== item.externalTask.accountId ||
      account?.id !== item.externalTask.accountId ||
      !binding.lists.some(({ id }) => id === item.externalTask.listId)
    )
      throw new ClickUpError('Reconnect the original account and List before changing this task.')
    if (
      item.externalTask.archived ||
      item.externalTask.notice ||
      ['unavailable', 'conflict'].includes(item.externalTask.availability)
    )
      throw new ClickUpError('Resolve this task’s ClickUp warning before continuing.')
    return item
  }
  async prepareTaskForExecution(id: string): Promise<void> {
    await this.exclusive(async () => {
      const item = (await this.state()).workItems.find((item) => item.id === id)
      if (!item || !this.linked(item)) return
      await this.editable(id)
      try {
        if ((await this.client.account()).id !== item.externalTask.accountId)
          throw new ClickUpError('Reconnect the original tracker account before execution.')
        await this.reconcile(id, await this.client.task(item.externalTask.id))
      } catch (error) {
        await this.unavailable(id)
        throw error
      }
      await this.editable(id)
      await this.updateItem(id, (current) => ({
        ...current,
        externalTask: { ...current.externalTask, touched: true }
      }))
    })
  }
  private async reconcile(id: string, task: RemoteTask): Promise<void> {
    await this.updateItem(id, (item) => reconcileTask(item, task))
  }
  private async unavailable(id: string): Promise<void> {
    await this.updateItem(id, (item) => ({
      ...item,
      externalTask: {
        ...item.externalTask,
        availability: 'unavailable',
        notice: item.externalTask.archived
          ? null
          : `${this.vendor === 'github' ? 'GitHub Issue' : 'ClickUp task'} unavailable. It may be deleted or inaccessible. Local work is preserved.`
      }
    }))
  }
  refresh(scope: { projectId?: string; workItemId?: string } = {}): Promise<void> {
    // A manual item refresh must not be satisfied by an unrelated in-flight board refresh.
    if (!scope.projectId && !scope.workItemId && this.refreshing) return this.refreshing
    const operation = this.exclusive(async () => {
      try {
        const account = (await this.credentials.read()).account
        if (!account) return
        const state = await this.state()
        if ((await this.client.account()).id !== account.id)
          throw new ClickUpError(
            'Connected ClickUp identity changed. Reconnect the original account.'
          )
        if (scope.workItemId) {
          const item = state.workItems.find(({ id }) => id === scope.workItemId)
          if (!item || !this.linked(item) || item.externalTask.accountId !== account.id)
            throw new ClickUpError('Task is not connected to this ClickUp account.')
          try {
            await this.reconcile(item.id, await this.client.task(item.externalTask.id))
          } catch (error) {
            await this.unavailable(item.id)
            throw error
          }
        } else await this.discover(state, account.id, scope.projectId)
        await this.outbound(scope, state)
        this.error = null
      } catch (error) {
        this.error =
          error instanceof Error ? error.message.slice(0, 500) : 'ClickUp refresh failed.'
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
      (project) => project[this.bindingKey]?.accountId === accountId
    )
    const lists = [
      ...new Set(projects.flatMap((project) => project[this.bindingKey]!.lists.map(({ id }) => id)))
    ]
    if (!lists.length) return
    const tasks = await this.client.assigned(lists, accountId)
    const remote = new Map<string, RemoteTask>()
    const unavailable = new Set<string>()
    let failure: unknown
    for (const item of state.workItems.filter(this.linked)) {
      const binding = projects.find(({ id }) => id === item.projectId)?.[this.bindingKey]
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
        .filter((project) => project[this.bindingKey]!.lists.some(({ id }) => listIds.includes(id)))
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
              notice:
                'This task is already linked through another ClickUp account. Reconnect its original account to continue.'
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
              notice:
                'ClickUp task unavailable. It may be deleted or inaccessible. Local work is preserved.'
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
        if (reconciled) {
          if (
            this.vendor === 'clickup' &&
            !discovered &&
            task.assignees.some(({ id }) => id === accountId)
          )
            reconciled.externalTask = {
              ...reconciled.externalTask!,
              availability: 'unavailable',
              notice:
                'This assigned task is no longer in the selected Lists. Restore its List membership or archive it locally.'
            }
          workItems.push(reconciled)
        }
      }
      return { ...current, workItems }
    })
    if (failure) throw failure
  }
  private async outbound(
    scope: { projectId?: string; workItemId?: string },
    baseline: PersistedAppState
  ): Promise<void> {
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
      const binding = state.projects.find(({ id }) => id === item.projectId)?.[this.bindingKey]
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
        await this.editable(item.id)
        const latest = (await this.state()).workItems.find(({ id }) => id === item.id)
        if (!latest || getWorkItemLifecycle(latest.timeline, latest.implementationRuns) !== stage)
          continue
        if (target && event !== task.lastEvent) {
          if (!list.statuses.includes(target))
            throw new ClickUpError(
              'Mapped ClickUp status is no longer available. Refresh List settings.'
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
            throw new ClickUpError(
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
                ...(this.vendor === 'github' ? { labels: confirmed.labels ?? [] } : {})
              },
              name: remote.name,
              description: taskContent(remote).description,
              ...(this.vendor === 'github'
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
            writeError:
              error instanceof Error ? error.message.slice(0, 500) : 'ClickUp update failed.'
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
