import { randomUUID } from 'node:crypto'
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
import { createWorkItemTimelineEntry } from '../../../shared/workItemTimeline.ts'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle.ts'
import { isConversationTurnActive } from '../../../shared/conversations.ts'
import { isPlanningEstimatePending } from '../../../shared/planning.ts'
import type { PersistenceService, PersistedAppState } from '../../persistence/PersistenceService.ts'
import { ClickUpClient, taskContent, type RemoteTask } from './ClickUpClient.ts'
import { ClickUpCredentials } from './ClickUpCredentials.ts'
import { ClickUpError } from './ClickUpError.ts'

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
function linked(item: WorkItemData): item is LinkedItem {
  return Boolean(item.externalTask)
}
function remoteFields(
  task: RemoteTask
): Pick<ExternalTask, 'status' | 'assignees' | 'priority' | 'dueDate' | 'syncedAt'> {
  return {
    status: task.status.status,
    assignees: task.assignees.map((user) => ({
      id: user.id,
      name: user.username ?? String(user.id)
    })),
    priority: task.priority?.priority ?? null,
    dueDate: task.due_date ?? null,
    syncedAt: new Date().toISOString()
  }
}
function reconcileTask(
  item: LinkedItem,
  state: PersistedAppState,
  task: RemoteTask
): WorkItemData | null {
  const assigned = task.assignees.some(({ id }) => id === item.externalTask.accountId)
  const acknowledged = item.externalTask.keptAssignment === assignment(task)
  if (!assigned && !acknowledged && !item.externalTask.archived && !hasTaskProgress(item, state))
    return null
  return {
    ...item,
    ...taskContent(task),
    externalTask: {
      ...item.externalTask,
      ...remoteFields(task),
      availability:
        item.externalTask.availability === 'conflict'
          ? 'conflict'
          : assigned
            ? 'assigned'
            : 'unassigned',
      keptAssignment: assigned ? null : acknowledged ? assignment(task) : null,
      notice:
        item.externalTask.availability === 'conflict'
          ? item.externalTask.notice
          : assigned || acknowledged || item.externalTask.archived
            ? null
            : 'This task is no longer assigned to you. Keep working or stop and archive locally.'
    }
  }
}

export class ClickUpService {
  private queue: Promise<unknown> = Promise.resolve()
  private refreshing: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private outboundTimer: ReturnType<typeof setTimeout> | undefined
  private interval = 30_000
  private error: string | null = null
  private nextRefreshAt: string | null = null
  private closed = false
  private observed = ''
  constructor(
    private readonly persistence: PersistenceService,
    private readonly credentials: ClickUpCredentials,
    private readonly client: ClickUpClient,
    private readonly changed: () => void = () => {},
    private readonly pullRequest: (item: WorkItemData) => Promise<string | null> = async () => null
  ) {}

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
        if (item.id !== id || !linked(item)) return [item]
        const next = update(item, state)
        return next ? [next] : []
      })
    }))
  }
  private async snapshot(
    lists?: Extract<ClickUpReply, { ok: true }>['lists']
  ): Promise<ClickUpReply> {
    const state = await this.state()
    return {
      ok: true,
      account: (await this.credentials.read()).account,
      projects: state.projects.map((project) => ({
        id: project.id,
        name: project.name,
        binding: project.taskSource ?? null
      })),
      items: state.workItems.filter(linked).map((item) => ({
        id: item.id,
        projectId: item.projectId,
        name: item.name,
        description: item.description,
        task: item.externalTask
      })),
      lists,
      error: this.error,
      nextRefreshAt: this.nextRefreshAt
    }
  }
  async request(input: unknown): Promise<ClickUpReply> {
    const parsed = clickUpRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid ClickUp request.' }
    try {
      if (parsed.data.action === 'state') return await this.snapshot()
      if (parsed.data.action === 'refresh') {
        await this.refresh(parsed.data)
        return await this.snapshot()
      }
      return await this.exclusive(async () => {
        const command = parsed.data
        switch (command.action) {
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
        }
        this.error = null
        this.changed()
        this.schedule(0)
        return this.snapshot()
      })
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message.slice(0, 500) : 'ClickUp operation failed.'
      }
    }
  }
  private async bind(command: Extract<ClickUpRequest, { action: 'bind' }>): Promise<void> {
    const account = (await this.credentials.read()).account
    const binding = command.binding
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
        binding &&
        state.projects.some(
          (project) =>
            project.id !== command.projectId &&
            project.taskSource?.accountId === binding.accountId &&
            project.taskSource.lists.some((list) => binding.lists.some(({ id }) => id === list.id))
        )
      )
        throw new ClickUpError('A selected List already feeds another Project.')
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === command.projectId
            ? { ...project, taskSource: binding ? taskSourceBindingSchema.parse(binding) : null }
            : project
        )
      }
    })
  }
  private async resolve(command: Extract<ClickUpRequest, { action: 'resolve' }>): Promise<void> {
    const item = (await this.state()).workItems.find(({ id }) => id === command.workItemId)
    if (!item || !linked(item)) throw new ClickUpError('Linked Work Item was not found.')
    if (command.resolution === 'keep') {
      if (item.externalTask.availability === 'conflict')
        throw new ClickUpError(
          'Choose a Project through the routing controls before keeping this task.'
        )
      const binding = (await this.state()).projects.find(
        ({ id }) => id === item.projectId
      )?.taskSource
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
      const target = state.projects.find(({ id }) => id === command.projectId)?.taskSource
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
          ({ taskSource }) =>
            taskSource?.accountId === item.externalTask.accountId &&
            taskSource.lists.some(({ id }) => item.externalTask.listIds.includes(id))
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
  private async edit(command: Extract<ClickUpRequest, { action: 'edit' }>): Promise<void> {
    const { item, remote } = await this.prepareEdit(command.workItemId)
    const content = taskContent(remote)
    if (command.status !== undefined) {
      const state = await this.state()
      const latest = state.workItems.find(({ id }) => id === item.id)
      if (!latest) throw new ClickUpError('Linked Work Item was not found.')
      const binding = state.projects.find(({ id }) => id === item.projectId)?.taskSource
      if (
        mappedTaskStatus(
          binding,
          item.externalTask.listId,
          getWorkItemLifecycle(latest.timeline, latest.implementationRuns)
        )
      )
        throw new ClickUpError(
          'ClickUp status is controlled by the mapping for the current Cubit stage.'
        )
      const list = binding?.lists.find(({ id }) => id === item.externalTask.listId)
      if (!list?.statuses.includes(command.status))
        throw new ClickUpError('Refresh Project List settings and choose an available status.')
    }
    if (
      content.name !== command.baseline.name ||
      content.description !== command.baseline.description ||
      (command.status !== undefined && remote.status.status !== command.baseline.status)
    ) {
      throw new ClickUpError(
        'This task changed in ClickUp. Your draft is retained; reload the current content before saving.'
      )
    }
    const body = {
      ...(command.name !== content.name ? { name: command.name } : {}),
      ...(command.description !== content.description
        ? { markdown_content: command.description }
        : {}),
      ...(command.status !== undefined && command.status !== remote.status.status
        ? { status: command.status }
        : {})
    }
    const updated = Object.keys(body).length
      ? await this.client.update(item.externalTask.id, body)
      : remote
    await this.reconcile(item.id, updated)
    const saved = taskContent(updated)
    if (
      saved.name !== command.name ||
      saved.description !== command.description ||
      (command.status !== undefined && updated.status.status !== command.status)
    )
      throw new ClickUpError(
        'ClickUp saved different content. Inspect the refreshed task before retrying; your draft was retained.'
      )
  }
  private async prepareEdit(id: string): Promise<{ item: LinkedItem; remote: RemoteTask }> {
    const item = await this.editable(id)
    await this.updateItem(item.id, (current) => ({
      ...current,
      externalTask: { ...current.externalTask, touched: true }
    }))
    const remote = await this.client.task(item.externalTask.id)
    await this.reconcile(item.id, remote)
    await this.editable(item.id)
    return { item, remote }
  }
  private async editable(id: string): Promise<LinkedItem> {
    const state = await this.state()
    const item = state.workItems.find((item) => item.id === id)
    const account = (await this.credentials.read()).account
    if (!item || !linked(item)) throw new ClickUpError('Linked Work Item was not found.')
    const binding = state.projects.find(({ id }) => id === item.projectId)?.taskSource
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
  async checkExecution(id: string): Promise<void> {
    await this.exclusive(async () => {
      const item = (await this.state()).workItems.find((item) => item.id === id)
      if (!item?.externalTask) return
      await this.editable(id)
      try {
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
    await this.updateItem(id, (item, state) => reconcileTask(item, state, task))
  }
  private async unavailable(id: string): Promise<void> {
    await this.updateItem(id, (item) => ({
      ...item,
      externalTask: {
        ...item.externalTask,
        availability: 'unavailable',
        notice: item.externalTask.archived
          ? null
          : 'ClickUp task unavailable. It may be deleted or inaccessible. Local work is preserved.'
      }
    }))
  }
  refresh(scope: { projectId?: string; workItemId?: string } = {}): Promise<void> {
    // A manual item refresh must not be satisfied by an unrelated in-flight board refresh.
    if (!scope.projectId && !scope.workItemId && this.refreshing) return this.refreshing
    const operation = this.exclusive(async () => {
      let shouldPoll = false
      try {
        const account = (await this.credentials.read()).account
        if (!account) return
        const state = await this.state()
        shouldPoll = state.projects.some(({ taskSource }) => taskSource?.accountId === account.id)
        if (scope.workItemId) {
          const item = state.workItems.find(({ id }) => id === scope.workItemId)
          if (!item || !linked(item) || item.externalTask.accountId !== account.id)
            throw new ClickUpError('Task is not connected to this ClickUp account.')
          try {
            await this.reconcile(item.id, await this.client.task(item.externalTask.id))
          } catch (error) {
            await this.unavailable(item.id)
            throw error
          }
        } else await this.discover(state, account.id, scope.projectId)
        await this.outbound()
        this.error = null
        this.interval = 30_000
      } catch (error) {
        this.error =
          error instanceof Error ? error.message.slice(0, 500) : 'ClickUp refresh failed.'
        this.interval = Math.min(30 * 60_000, Math.max(60_000, this.interval * 2))
        throw error
      } finally {
        if (shouldPoll) this.schedule()
        else {
          clearTimeout(this.timer)
          this.nextRefreshAt = null
        }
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
    const projects = state.projects.filter((project) => project.taskSource?.accountId === accountId)
    const lists = [
      ...new Set(projects.flatMap((project) => project.taskSource!.lists.map(({ id }) => id)))
    ]
    if (!lists.length) return
    const tasks = await this.client.assigned(lists, accountId)
    const remote = new Map<string, RemoteTask>()
    const unavailable = new Set<string>()
    let failure: unknown
    for (const item of state.workItems.filter(linked)) {
      const binding = projects.find(({ id }) => id === item.projectId)?.taskSource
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
        .filter((project) => project.taskSource!.lists.some(({ id }) => listIds.includes(id)))
        .map(({ id }) => id)
    await this.change((current) => {
      const workItems: WorkItemData[] = []
      for (const original of current.workItems) {
        if (!linked(original)) {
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
        const reconciled = reconcileTask(item, current, task)
        if (reconciled) {
          if (!discovered && task.assignees.some(({ id }) => id === accountId))
            reconciled.externalTask = {
              ...reconciled.externalTask!,
              availability: 'unavailable',
              notice:
                'This assigned task is no longer in the selected Lists. Restore its List membership or archive it locally.'
            }
          workItems.push(reconciled)
        }
      }
      const known = new Set(
        current.workItems.filter(linked).map(({ externalTask }) => externalTask.id)
      )
      for (const { task, listIds } of tasks.values()) {
        if (known.has(task.id) || !task.assignees.some(({ id }) => id === accountId)) continue
        const targets = routes(listIds)
        if (!targets.length || !current.projects.some(({ id }) => id === targets[0])) continue
        const externalTask: ExternalTask = {
          vendor: 'clickup',
          id: task.id,
          accountId,
          listId: listIds[0],
          listIds,
          keptRoute: null,
          url: `https://app.clickup.com/t/${task.id}`,
          ...remoteFields(task),
          availability: targets.length > 1 ? 'conflict' : 'assigned',
          notice:
            targets.length > 1
              ? 'This task belongs to Lists feeding multiple Projects. Choose its Project.'
              : null,
          keptAssignment: null,
          touched: false,
          archived: false,
          lastEvent: null,
          postedPRs: [],
          writeError: null
        }
        workItems.push({
          id: randomUUID(),
          projectId: targets[0],
          ...taskContent(task),
          assistanceMode: true,
          ordering:
            Math.max(
              -1,
              ...workItems
                .filter(({ projectId }) => projectId === targets[0])
                .map(({ ordering }) => ordering)
            ) + 1,
          timeline: [
            createWorkItemTimelineEntry({
              type: 'work_item_created',
              description: 'Imported from ClickUp.'
            })
          ],
          promotion: null,
          manualPlanningResult: null,
          workspace: null,
          implementationRuns: [],
          reviewRuns: [],
          externalTask
        })
      }
      return { ...current, workItems }
    })
    if (failure) throw failure
  }
  private async outbound(): Promise<void> {
    const account = (await this.credentials.read()).account
    if (!account) return
    const state = await this.state()
    const quietEvents = new Map<string, string>()
    for (const item of state.workItems.filter(linked)) {
      const task = item.externalTask
      const binding = state.projects.find(({ id }) => id === item.projectId)?.taskSource
      if (
        !binding ||
        binding.accountId !== account.id ||
        task.accountId !== account.id ||
        task.archived ||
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
          if (remote.status.status !== target)
            await this.reconcile(item.id, await this.client.update(task.id, { status: target }))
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
  stateChanged(state: PersistedAppState): void {
    const key = JSON.stringify([
      state.projects.map(({ id, taskSource }) => [id, taskSource]),
      state.workItems
        .filter(linked)
        .map((item) => [item.id, getWorkItemLifecycle(item.timeline, item.implementationRuns)])
    ])
    if (key === this.observed) return
    this.observed = key
    if (this.closed || this.outboundTimer) return
    this.outboundTimer = setTimeout(() => {
      this.outboundTimer = undefined
      void this.exclusive(() => this.outbound()).catch((error) => {
        this.error = error instanceof Error ? error.message : 'ClickUp update failed.'
        this.changed()
      })
    }, 1000)
    this.outboundTimer.unref()
  }
  start(): void {
    this.schedule(0)
  }
  private schedule(delay = this.interval): void {
    if (this.closed) return
    clearTimeout(this.timer)
    const wait = Math.max(delay, this.client.retryAt - Date.now(), 0)
    this.nextRefreshAt = new Date(Date.now() + wait).toISOString()
    this.timer = setTimeout(() => {
      void this.refresh().catch(() => undefined)
    }, wait)
    this.timer.unref()
  }
  async close(): Promise<void> {
    this.closed = true
    clearTimeout(this.timer)
    clearTimeout(this.outboundTimer)
    await this.queue
  }
}
