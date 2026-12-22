import { createHash, randomUUID } from 'node:crypto'
import type { WorkItemData } from '../../../shared/projects.ts'
import {
  publicationPreviewSchema,
  type PublicationPreview,
  type PublicationOutcome,
  type LinkPreview
} from '../../../shared/integrations/taskSources/publication.ts'
import type { PersistedAppState, PersistenceService } from '../../persistence/PersistenceService.ts'
import { createWorkItemTimelineEntry } from '../../../shared/workItemTimeline.ts'
import {
  taskContent,
  type RemoteTask,
  type TaskSourceClient,
  type TaskSourceCredentials
} from './TaskSourceAdapter.ts'
import { publicationKeys, type TaskSourceDescriptor } from './TaskSourceDescriptor.ts'
import { TaskSourceError } from './TaskSourceError.ts'
import { externalTask, remoteFields } from './externalTask.ts'
import type { TaskSourceBinding } from '../../../shared/integrations/taskSources/externalTask.ts'
import { publicationContent } from './publicationDescription.ts'

function revision(item: WorkItemData): string {
  return createHash('sha256')
    .update(JSON.stringify([item.name, item.description, item.executionInput ?? null]))
    .digest('hex')
}

function linkValues(
  task: RemoteTask
): Pick<LinkPreview, 'name' | 'description' | 'status' | 'priority' | 'assignees' | 'labels'> {
  const metadata = remoteFields(task)
  return {
    ...taskContent(task),
    status: metadata.status,
    priority: metadata.priority,
    assignees: metadata.assignees,
    ...(metadata.labels ? { labels: metadata.labels } : {})
  }
}

export class TaskSourcePublication {
  constructor(
    private readonly source: TaskSourceDescriptor,
    private readonly persistence: PersistenceService,
    private readonly credentials: TaskSourceCredentials,
    private readonly client: TaskSourceClient
  ) {}

  /** Whether another tracker may already hold a task for this Work Item. */
  private uncertainElsewhere(item: WorkItemData): boolean {
    return publicationKeys.some(
      (key) => key !== this.source.publicationKey && item[key]?.state === 'uncertain'
    )
  }

  private async state(): Promise<PersistedAppState> {
    const result = await this.persistence.load()
    if (!result.ok) throw new TaskSourceError('Local state could not be read; publication stopped.')
    return result.value
  }
  private async change(update: (state: PersistedAppState) => PersistedAppState): Promise<void> {
    const result = await this.persistence.update((state) => ({ ok: true, value: update(state) }))
    if (!result.ok)
      throw new TaskSourceError('Local state could not be saved; publication stopped.')
  }
  async destination(
    projectId: string,
    listId?: string
  ): Promise<{
    account: { id: number; name: string }
    binding: TaskSourceBinding
    selected: TaskSourceBinding['lists'][number] | undefined
  }> {
    const account = (await this.credentials.read()).account
    if (!account || (await this.client.account()).id !== account.id)
      throw new TaskSourceError(
        `Reconnect the original ${this.source.label} identity before continuing.`
      )
    const binding = (await this.state()).projects.find(({ id }) => id === projectId)?.[
      this.source.bindingKey
    ]
    if (!binding || binding.accountId !== account.id)
      throw new TaskSourceError(
        `Connect this Project to the original ${this.source.label} account first.`
      )
    const selected = binding.lists.find(({ id }) => id === listId)
    if (listId && !selected)
      throw new TaskSourceError(`Choose a connected ${this.source.label} destination.`)
    const remote = selected ? await this.client.list(selected.id) : null
    return {
      account,
      binding,
      selected:
        selected && remote
          ? {
              ...selected,
              name: remote.name,
              statuses: remote.statuses.map(({ status }) => status)
            }
          : undefined
    }
  }
  async preview(
    projectId: string,
    listId: string,
    workItemIds: string[],
    parentId: string | null
  ): Promise<PublicationPreview[]> {
    const { account, selected } = await this.destination(projectId, listId)
    if (parentId && (await this.client.task(parentId)).list.id !== listId)
      throw new TaskSourceError('The parent task must belong to the selected List.')
    const state = await this.state()
    const token = await this.credentials.token()
    return Promise.all(
      [...new Set(workItemIds)].map(async (id) => {
        const item = state.workItems.find((item) => item.id === id && item.projectId === projectId)
        if (!item) throw new TaskSourceError('Work Item was not found in this Project.')
        if (item.externalTask && item[this.source.publicationKey]?.state !== 'published')
          throw new TaskSourceError('This Work Item is already linked; use refresh instead.')
        if (this.uncertainElsewhere(item))
          throw new TaskSourceError('Reconcile the existing publication before changing trackers.')
        if (item[this.source.publicationKey]) return item[this.source.publicationKey]!.preview
        if (token && (item.name.includes(token) || item.description.includes(token)))
          throw new TaskSourceError(
            'Remove the connected credential from Work Item content before publication.'
          )
        const contentRevision = revision(item)
        const marker = `Cubit publication: ${item.id}`
        const description = `${await publicationContent(item)}\n\n---\nGenerated by Cubit, Work Item revision ${contentRevision}.\nSpecification revision: ${item.executionInput?.specificationRevisionId ?? 'local Work Item'}.\n${marker}`
        if (token && description.includes(token))
          throw new TaskSourceError(
            'Remove the connected credential from publication content first.'
          )
        const { contentLimit } = this.source
        if (description.length > contentLimit)
          throw new TaskSourceError(
            `Publication content exceeds ${contentLimit} characters. Shorten the reviewed scope before publishing.`
          )
        return publicationPreviewSchema.parse({
          workItemId: id,
          projectId,
          accountId: account.id,
          listId,
          listName: selected!.name,
          parentId,
          name: item.name,
          revision: contentRevision,
          marker,
          description
        })
      })
    )
  }
  async publish(previews: PublicationPreview[]): Promise<void> {
    for (const preview of previews) {
      const current = (await this.state()).workItems.find(({ id }) => id === preview.workItemId)
      if (!current) throw new TaskSourceError('Work Item was removed; publication stopped.')
      if (current[this.source.publicationKey]) {
        if (
          JSON.stringify(current[this.source.publicationKey]!.preview) !== JSON.stringify(preview)
        )
          throw new TaskSourceError('Publication intent differs from the reviewed preview.')
        if (current[this.source.publicationKey]!.state !== 'published')
          await this.reconcile(current.id)
        continue
      }
      const fresh = (
        await this.preview(
          preview.projectId,
          preview.listId,
          [preview.workItemId],
          preview.parentId
        )
      )[0]
      if (JSON.stringify(fresh) !== JSON.stringify(preview))
        throw new TaskSourceError(
          'Work Item or destination changed. Review a new publication preview.'
        )
      await this.recordOutcome(current.id, {
        operationId: randomUUID(),
        preview,
        state: 'uncertain',
        taskId: null,
        error: null
      })
      try {
        const task = await this.client.create(preview.listId, {
          name: preview.name,
          markdown_content: preview.description,
          parent: preview.parentId
        })
        await this.attach(current.id, task, preview.accountId, preview.projectId, true)
      } catch {
        // The provider may have created the task even when no usable response reached us.
        await this.recordError(
          current.id,
          'Creation outcome is uncertain. Reconcile before retrying; never publish a replacement blindly.'
        )
      }
    }
  }
  private async recordOutcome(id: string, outcome: PublicationOutcome): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) => {
        if (item.id !== id) return item
        if (item.externalTask || item[this.source.publicationKey] || this.uncertainElsewhere(item))
          throw new TaskSourceError('Work Item already has a publication or link.')
        const binding = state.projects.find((project) => project.id === item.projectId)?.[
          this.source.bindingKey
        ]
        if (
          revision(item) !== outcome.preview.revision ||
          item.projectId !== outcome.preview.projectId ||
          binding?.accountId !== outcome.preview.accountId ||
          !binding.lists.some((list) => list.id === outcome.preview.listId)
        )
          throw new TaskSourceError(
            'Work Item or destination changed before publication. Review again.'
          )
        return { ...item, [this.source.publicationKey]: outcome }
      })
    }))
  }
  private async recordError(id: string, error: string): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === id && item[this.source.publicationKey]
          ? {
              ...item,
              [this.source.publicationKey]: { ...item[this.source.publicationKey], error }
            }
          : item
      )
    }))
  }
  private async attach(
    id: string,
    task: RemoteTask,
    accountId: number,
    projectId: string,
    publication = false
  ): Promise<void> {
    await this.change((state) => {
      const item = state.workItems.find((item) => item.id === id)
      if (
        !item ||
        item.externalTask ||
        (!publication && publicationKeys.some((key) => item[key]?.state === 'uncertain'))
      )
        throw new TaskSourceError('Work Item is missing or already linked.')
      const binding = state.projects.find((project) => project.id === projectId)?.[
        this.source.bindingKey
      ]
      if (
        item.projectId !== projectId ||
        binding?.accountId !== accountId ||
        !binding.lists.some((list) => list.id === task.list.id)
      )
        throw new TaskSourceError(
          'Project or destination changed before linking. Local work was preserved.'
        )
      if (
        state.workItems.some(
          (item) =>
            item.externalTask?.vendor === this.source.vendor &&
            item.externalTask.id === task.id &&
            item.id !== id
        )
      )
        throw new TaskSourceError('This remote task is already linked to a Work Item.')
      if (
        publication &&
        (task.list.id !== item[this.source.publicationKey]?.preview.listId ||
          !taskContent(task)
            .description.split('\n')
            .includes(item[this.source.publicationKey]!.preview.marker))
      )
        throw new TaskSourceError(
          'Created task identity/content is unsupported; reconcile manually.'
        )
      return {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id !== id
            ? item
            : {
                ...item,
                name: task.name,
                externalTask: externalTask(task, accountId, this.source.vendor),
                ...(publication
                  ? {
                      [this.source.publicationKey]: {
                        ...item[this.source.publicationKey]!,
                        state: 'published' as const,
                        taskId: task.id,
                        error: null
                      }
                    }
                  : {})
              }
        )
      }
    })
  }
  async reconcile(id: string, taskId?: string): Promise<void> {
    const item = (await this.state()).workItems.find((item) => item.id === id)
    const intent = item?.[this.source.publicationKey]
    if (!intent) throw new TaskSourceError('No publication intent exists for this Work Item.')
    if (intent.state === 'published') return
    await this.destination(intent.preview.projectId, intent.preview.listId)
    const matches = taskId
      ? [await this.client.task(taskId)]
      : await this.client.markerMatches(intent.preview.listId, intent.preview.marker)
    if (matches.length !== 1) {
      await this.recordError(
        id,
        `Found ${matches.length} publication matches. Manual reconciliation is required; no new task was created.`
      )
      return
    }
    await this.attach(id, matches[0], intent.preview.accountId, intent.preview.projectId, true)
  }
  async previewLink(projectId: string, taskId: string, workItemId?: string): Promise<LinkPreview> {
    const task = await this.client.task(taskId)
    if (task.id !== taskId)
      throw new TaskSourceError(`${this.source.label} returned another task identity.`)
    const { account, selected } = await this.destination(projectId, task.list.id)
    const state = await this.state()
    if (
      state.workItems.some(
        (item) =>
          item.externalTask?.vendor === this.source.vendor && item.externalTask.id === taskId
      )
    )
      throw new TaskSourceError(`This ${this.source.label} task is already linked.`)
    if (
      workItemId &&
      !state.workItems.some(
        (item) =>
          item.id === workItemId &&
          item.projectId === projectId &&
          !item.externalTask &&
          !this.uncertainElsewhere(item) &&
          (!item[this.source.publicationKey] ||
            (item[this.source.publicationKey]!.state === 'published' &&
              item[this.source.publicationKey]!.taskId === taskId))
      )
    )
      throw new TaskSourceError('Choose an unlinked local Work Item without a publication intent.')
    return {
      projectId,
      workItemId: workItemId ?? null,
      accountId: account.id,
      taskId,
      listId: task.list.id,
      listName: selected!.name,
      ...linkValues(task)
    }
  }
  async link(preview: LinkPreview): Promise<void> {
    const fresh = await this.previewLink(
      preview.projectId,
      preview.taskId,
      preview.workItemId ?? undefined
    )
    if (JSON.stringify(fresh) !== JSON.stringify(preview))
      throw new TaskSourceError('Remote task changed. Review its values again before linking.')
    const task = await this.client.task(preview.taskId)
    if (
      task.list.id !== preview.listId ||
      JSON.stringify(linkValues(task)) !==
        JSON.stringify({
          name: preview.name,
          description: preview.description,
          status: preview.status,
          priority: preview.priority,
          assignees: preview.assignees,
          ...(preview.labels ? { labels: preview.labels } : {})
        })
    )
      throw new TaskSourceError('Remote content changed. Review again.')
    if (preview.workItemId)
      return this.attach(preview.workItemId, task, preview.accountId, preview.projectId)
    await this.change((state) => {
      const binding = state.projects.find((project) => project.id === preview.projectId)?.[
        this.source.bindingKey
      ]
      if (
        binding?.accountId !== preview.accountId ||
        !binding.lists.some((list) => list.id === preview.listId)
      )
        throw new TaskSourceError('Project destination changed before import. Review again.')
      if (
        state.workItems.some(
          (item) =>
            item.externalTask?.vendor === this.source.vendor && item.externalTask.id === task.id
        )
      )
        throw new TaskSourceError('This task is already linked.')
      const item: WorkItemData = {
        id: randomUUID(),
        projectId: preview.projectId,
        ...taskContent(task),
        assistanceMode: true,
        ordering:
          Math.max(
            -1,
            ...state.workItems
              .filter((item) => item.projectId === preview.projectId)
              .map((item) => item.ordering)
          ) + 1,
        timeline: [
          createWorkItemTimelineEntry({
            type: 'work_item_created',
            description: `Imported after reviewing ${this.source.label} values and metadata authority.`
          })
        ],
        promotion: null,
        manualPlanningResult: null,
        workspace: null,
        implementationRuns: [],
        reviewRuns: [],
        externalTask: {
          ...externalTask(task, preview.accountId, this.source.vendor),
          touched: false
        }
      }
      return { ...state, workItems: [...state.workItems, item] }
    })
  }
  async unlink(id: string): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) => {
        if (item.id !== id || item.externalTask?.vendor !== this.source.vendor) return item
        const { externalTask: task, ...local } = item
        return task
          ? { ...local, taskSourceHistory: [...(item.taskSourceHistory ?? []), task] }
          : local
      })
    }))
  }
}
