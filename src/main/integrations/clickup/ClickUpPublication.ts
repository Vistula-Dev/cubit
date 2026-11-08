import type {
  TaskSourceClient,
  TaskSourceCredentials,
  TaskSourceVendor
} from './TaskSourceAdapter.ts'
import { createHash, randomUUID } from 'node:crypto'
import type { WorkItemData } from '../../../shared/projects.ts'
import {
  publicationPreviewSchema,
  type PublicationPreview,
  type PublicationOutcome,
  type LinkPreview
} from '../../../shared/integrations/clickup/publication.ts'
import type { PersistedAppState, PersistenceService } from '../../persistence/PersistenceService.ts'
import { createWorkItemTimelineEntry } from '../../../shared/workItemTimeline.ts'
import { taskContent, type RemoteTask } from './ClickUpClient.ts'
import { ClickUpError } from './ClickUpError.ts'
import { externalTask, remoteFields } from './externalTask.ts'
import type { TaskSourceBinding } from '../../../shared/taskSources.ts'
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

export class ClickUpPublication {
  constructor(
    private readonly persistence: PersistenceService,
    private readonly credentials: TaskSourceCredentials,
    private readonly client: TaskSourceClient,
    private readonly vendor: TaskSourceVendor = 'clickup'
  ) {}

  private get bindingKey(): 'taskSource' | 'githubIssuesSource' {
    return this.vendor === 'clickup' ? 'taskSource' : 'githubIssuesSource'
  }
  private get publicationKey(): 'clickUpPublication' | 'githubIssuePublication' {
    return this.vendor === 'clickup' ? 'clickUpPublication' : 'githubIssuePublication'
  }

  private async state(): Promise<PersistedAppState> {
    const result = await this.persistence.load()
    if (!result.ok) throw new ClickUpError('Local state could not be read; publication stopped.')
    return result.value
  }
  private async change(update: (state: PersistedAppState) => PersistedAppState): Promise<void> {
    const result = await this.persistence.update((state) => ({ ok: true, value: update(state) }))
    if (!result.ok) throw new ClickUpError('Local state could not be saved; publication stopped.')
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
      throw new ClickUpError('Reconnect the original ClickUp identity before continuing.')
    const binding = (await this.state()).projects.find(({ id }) => id === projectId)?.[
      this.bindingKey
    ]
    if (!binding || binding.accountId !== account.id)
      throw new ClickUpError('Connect this Project to the original ClickUp account first.')
    const selected = binding.lists.find(({ id }) => id === listId)
    if (listId && !selected) throw new ClickUpError('Choose a connected ClickUp destination.')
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
      throw new ClickUpError('The parent task must belong to the selected List.')
    const state = await this.state()
    const token = await this.credentials.token()
    return Promise.all(
      [...new Set(workItemIds)].map(async (id) => {
        const item = state.workItems.find((item) => item.id === id && item.projectId === projectId)
        if (!item) throw new ClickUpError('Work Item was not found in this Project.')
        if (item.externalTask && item[this.publicationKey]?.state !== 'published')
          throw new ClickUpError('This Work Item is already linked; use refresh instead.')
        if (
          (this.vendor === 'github' ? item.clickUpPublication : item.githubIssuePublication)
            ?.state === 'uncertain'
        )
          throw new ClickUpError('Reconcile the existing publication before changing trackers.')
        if (item[this.publicationKey]) return item[this.publicationKey]!.preview
        if (token && (item.name.includes(token) || item.description.includes(token)))
          throw new ClickUpError(
            'Remove the connected credential from Work Item content before publication.'
          )
        const contentRevision = revision(item)
        const marker = `Cubit publication: ${item.id}`
        const description = `${await publicationContent(item)}\n\n---\nGenerated by Cubit, Work Item revision ${contentRevision}.\nSpecification revision: ${item.executionInput?.specificationRevisionId ?? 'local Work Item'}.\n${marker}`
        if (token && description.includes(token))
          throw new ClickUpError('Remove the connected credential from publication content first.')
        const contentLimit = this.vendor === 'github' ? 65_000 : 100_000
        if (description.length > contentLimit)
          throw new ClickUpError(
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
      if (!current) throw new ClickUpError('Work Item was removed; publication stopped.')
      if (current[this.publicationKey]) {
        if (JSON.stringify(current[this.publicationKey]!.preview) !== JSON.stringify(preview))
          throw new ClickUpError('Publication intent differs from the reviewed preview.')
        if (current[this.publicationKey]!.state !== 'published') await this.reconcile(current.id)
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
        throw new ClickUpError(
          'Work Item or destination changed. Review a new publication preview.'
        )
      await this.outcome(current.id, {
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
  private async outcome(id: string, outcome: PublicationOutcome): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) => {
        if (item.id !== id) return item
        if (
          item.externalTask ||
          item[this.publicationKey] ||
          item.clickUpPublication?.state === 'uncertain' ||
          item.githubIssuePublication?.state === 'uncertain'
        )
          throw new ClickUpError('Work Item already has a publication or link.')
        const binding = state.projects.find((project) => project.id === item.projectId)?.[
          this.bindingKey
        ]
        if (
          revision(item) !== outcome.preview.revision ||
          item.projectId !== outcome.preview.projectId ||
          binding?.accountId !== outcome.preview.accountId ||
          !binding.lists.some((list) => list.id === outcome.preview.listId)
        )
          throw new ClickUpError(
            'Work Item or destination changed before publication. Review again.'
          )
        return { ...item, [this.publicationKey]: outcome }
      })
    }))
  }
  private async recordError(id: string, error: string): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) =>
        item.id === id && item[this.publicationKey]
          ? { ...item, [this.publicationKey]: { ...item[this.publicationKey], error } }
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
        (!publication &&
          (item.clickUpPublication?.state === 'uncertain' ||
            item.githubIssuePublication?.state === 'uncertain'))
      )
        throw new ClickUpError('Work Item is missing or already linked.')
      const binding = state.projects.find((project) => project.id === projectId)?.[this.bindingKey]
      if (
        item.projectId !== projectId ||
        binding?.accountId !== accountId ||
        !binding.lists.some((list) => list.id === task.list.id)
      )
        throw new ClickUpError(
          'Project or destination changed before linking. Local work was preserved.'
        )
      if (
        state.workItems.some(
          (item) =>
            item.externalTask?.vendor === this.vendor &&
            item.externalTask.id === task.id &&
            item.id !== id
        )
      )
        throw new ClickUpError('This remote task is already linked to a Work Item.')
      if (
        publication &&
        (task.list.id !== item[this.publicationKey]?.preview.listId ||
          !taskContent(task)
            .description.split('\n')
            .includes(item[this.publicationKey]!.preview.marker))
      )
        throw new ClickUpError('Created task identity/content is unsupported; reconcile manually.')
      return {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id !== id
            ? item
            : {
                ...item,
                name: task.name,
                externalTask: externalTask(task, accountId, this.vendor),
                ...(publication
                  ? {
                      [this.publicationKey]: {
                        ...item[this.publicationKey]!,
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
    const intent = item?.[this.publicationKey]
    if (!intent) throw new ClickUpError('No publication intent exists for this Work Item.')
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
    if (task.id !== taskId) throw new ClickUpError('ClickUp returned another task identity.')
    const { account, selected } = await this.destination(projectId, task.list.id)
    const state = await this.state()
    if (
      state.workItems.some(
        (item) => item.externalTask?.vendor === this.vendor && item.externalTask.id === taskId
      )
    )
      throw new ClickUpError('This ClickUp task is already linked.')
    if (
      workItemId &&
      !state.workItems.some(
        (item) =>
          item.id === workItemId &&
          item.projectId === projectId &&
          !item.externalTask &&
          (this.vendor === 'github' ? item.clickUpPublication : item.githubIssuePublication)
            ?.state !== 'uncertain' &&
          (!item[this.publicationKey] ||
            (item[this.publicationKey]!.state === 'published' &&
              item[this.publicationKey]!.taskId === taskId))
      )
    )
      throw new ClickUpError('Choose an unlinked local Work Item without a publication intent.')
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
      throw new ClickUpError('Remote task changed. Review its values again before linking.')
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
      throw new ClickUpError('Remote content changed. Review again.')
    if (preview.workItemId)
      return this.attach(preview.workItemId, task, preview.accountId, preview.projectId)
    await this.change((state) => {
      const binding = state.projects.find((project) => project.id === preview.projectId)?.[
        this.bindingKey
      ]
      if (
        binding?.accountId !== preview.accountId ||
        !binding.lists.some((list) => list.id === preview.listId)
      )
        throw new ClickUpError('Project destination changed before import. Review again.')
      if (
        state.workItems.some(
          (item) => item.externalTask?.vendor === this.vendor && item.externalTask.id === task.id
        )
      )
        throw new ClickUpError('This task is already linked.')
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
            description: `Imported after reviewing ${this.vendor === 'github' ? 'GitHub Issues' : 'ClickUp'} values and metadata authority.`
          })
        ],
        promotion: null,
        manualPlanningResult: null,
        workspace: null,
        implementationRuns: [],
        reviewRuns: [],
        externalTask: { ...externalTask(task, preview.accountId, this.vendor), touched: false }
      }
      return { ...state, workItems: [...state.workItems, item] }
    })
  }
  async unlink(id: string): Promise<void> {
    await this.change((state) => ({
      ...state,
      workItems: state.workItems.map((item) => {
        if (item.id !== id || item.externalTask?.vendor !== this.vendor) return item
        const { externalTask: task, ...local } = item
        return task
          ? { ...local, taskSourceHistory: [...(item.taskSourceHistory ?? []), task] }
          : local
      })
    }))
  }
}
