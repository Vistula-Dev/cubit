import { createHash, randomUUID } from 'node:crypto'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { ExternalTask } from '../../../shared/taskSources.ts'
import {
  deliveryPreviewSchema,
  type DeliveryPreview,
  type DependencyLink
} from '../../../shared/integrations/clickup/publication.ts'
import type { ClickUpEdit } from '../../../shared/integrations/clickup/metadata.ts'
import { createWorkItemTimelineEntry } from '../../../shared/workItemTimeline.ts'
import type { PersistedAppState, PersistenceService } from '../../persistence/PersistenceService.ts'
import { ClickUpError } from './ClickUpError.ts'
import type { TaskSourceClient, TaskSourceCredentials } from './TaskSourceAdapter.ts'

type LinkedItem = WorkItemData & { externalTask: ExternalTask }

/**
 * Joins accepted local delivery to linked ClickUp tasks: blocker edges, reviewed delivery
 * evidence, and human resolution of changed remote descriptions. Remote values never change
 * accepted execution input.
 */
export class ClickUpDelivery {
  constructor(
    private readonly persistence: PersistenceService,
    private readonly credentials: TaskSourceCredentials,
    private readonly client: TaskSourceClient,
    private readonly pullRequest: (item: WorkItemData) => Promise<string | null>,
    private readonly edit: (command: ClickUpEdit) => Promise<void>
  ) {}

  private async state(): Promise<PersistedAppState> {
    const result = await this.persistence.load()
    if (!result.ok) throw new ClickUpError('Local state could not be read. Refresh and retry.')
    return result.value
  }
  private async updateItem(
    id: string,
    update: (item: LinkedItem) => WorkItemData[]
  ): Promise<void> {
    const result = await this.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.flatMap((item) =>
          item.id === id && item.externalTask?.vendor === 'clickup'
            ? update(item as LinkedItem)
            : [item]
        )
      }
    }))
    if (!result.ok) throw new ClickUpError('Local state could not be saved. Refresh and retry.')
  }
  private async account(): Promise<number> {
    const account = (await this.credentials.read()).account
    if (!account || (await this.client.account()).id !== account.id)
      throw new ClickUpError('Reconnect the original ClickUp identity before continuing.')
    return account.id
  }
  private async linked(id: string): Promise<LinkedItem> {
    const item = (await this.state()).workItems.find((item) => item.id === id)
    if (item?.externalTask?.vendor !== 'clickup')
      throw new ClickUpError('This Work Item is not linked to ClickUp.')
    return item as LinkedItem
  }

  /** Links missing blocker edges whose tasks both exist remotely; each edge outcome is kept. */
  async publishDependencies(projectId: string): Promise<void> {
    const { addDependency } = this.client
    if (!addDependency) throw new ClickUpError('Dependencies are unavailable for this tracker.')
    const accountId = await this.account()
    const state = await this.state()
    const remote = (id: string): ExternalTask | undefined => {
      const task = state.workItems.find((item) => item.id === id)?.externalTask
      return task?.vendor === 'clickup' && task.accountId === accountId ? task : undefined
    }
    for (const item of state.workItems) {
      const task = remote(item.id)
      if (item.projectId !== projectId || !task || !item.executionInput) continue
      const edges = item.executionInput.blockerWorkItemIds.flatMap((blockerWorkItemId) => {
        const blocker = remote(blockerWorkItemId)
        return blocker &&
          !task.dependencyLinks?.some(
            (link) =>
              link.blockerWorkItemId === blockerWorkItemId &&
              link.blockerTaskId === blocker.id &&
              link.state === 'linked'
          )
          ? [{ blockerWorkItemId, blockerTaskId: blocker.id }]
          : []
      })
      if (!edges.length) continue
      const outcomes: DependencyLink[] = []
      let existing: { task_id: string; depends_on: string }[] | null = null
      for (const edge of edges) {
        try {
          // A previous attempt may have reached ClickUp without a usable response.
          existing ??= (await this.client.task(task.id)).dependencies ?? []
          if (
            !existing.some(
              (link) => link.task_id === task.id && link.depends_on === edge.blockerTaskId
            )
          )
            await addDependency.call(this.client, task.id, edge.blockerTaskId)
          outcomes.push({ ...edge, state: 'linked', error: null })
        } catch (error) {
          outcomes.push({
            ...edge,
            state: 'failed',
            error: error instanceof Error ? error.message.slice(0, 500) : 'Dependency failed.'
          })
        }
      }
      await this.updateItem(item.id, (current) => [
        {
          ...current,
          externalTask: {
            ...current.externalTask,
            dependencyLinks: [
              ...(current.externalTask.dependencyLinks ?? []).filter(
                (link) =>
                  !outcomes.some(
                    ({ blockerWorkItemId }) => blockerWorkItemId === link.blockerWorkItemId
                  )
              ),
              ...outcomes
            ]
          }
        }
      ])
    }
  }

  async previewDelivery(workItemId: string, status: string | null): Promise<DeliveryPreview> {
    const accountId = await this.account()
    const state = await this.state()
    const item = await this.linked(workItemId)
    if (item.externalTask.accountId !== accountId)
      throw new ClickUpError('Reconnect the account that owns this ClickUp task.')
    const accepted = item.timeline.findLast((entry) => entry.type === 'implementation_accepted')
    if (accepted?.type !== 'implementation_accepted' || !accepted.payload)
      throw new ClickUpError('Accept an implementation before publishing delivery evidence.')
    const list = state.projects
      .find(({ id }) => id === item.projectId)
      ?.taskSource?.lists.find(({ id }) => id === item.externalTask.listId)
    if (status && !list?.statuses.includes(status))
      throw new ClickUpError('Choose a status available in the connected List.')
    const checks = item.timeline.findLast((entry) => entry.type === 'checks_complete')
    const pr = await this.pullRequest(item)
    const body = [
      '## Cubit delivery evidence',
      `Accepted result: commit \`${accepted.payload.commit.slice(0, 12)}\` — ${accepted.payload.message.split('\n')[0]}`,
      `Checks: ${checks?.type === 'checks_complete' ? `${checks.payload.successful} passed, ${checks.payload.failed} failed, ${checks.payload.cancelled} cancelled` : 'no completed check run recorded'}.`,
      `Pull request: ${pr ?? 'none recorded'}.`,
      ...(status ? [`Business status: ${status}.`] : []),
      'Posting this evidence does not merge, accept, or close any work.'
    ].join('\n')
    const marker = `Cubit delivery: ${item.id}/${createHash('sha256').update(body).digest('hex').slice(0, 16)}`
    return deliveryPreviewSchema.parse({
      workItemId,
      taskId: item.externalTask.id,
      accountId,
      text: `${body}\n\n${marker}`,
      marker,
      status
    })
  }

  async publishDelivery(preview: DeliveryPreview): Promise<void> {
    const { postOnce } = this.client
    if (!postOnce) throw new ClickUpError('Delivery comments are unavailable for this tracker.')
    const fresh = await this.previewDelivery(preview.workItemId, preview.status)
    if (JSON.stringify(fresh) !== JSON.stringify(preview))
      throw new ClickUpError('Delivery evidence changed. Review the new preview.')
    const record = (state: 'uncertain' | 'posted', error: string | null): Promise<void> =>
      this.updateItem(preview.workItemId, (item) => [
        {
          ...item,
          externalTask: {
            ...item.externalTask,
            deliveries: [
              ...(item.externalTask.deliveries ?? []).filter(
                (outcome) => outcome.preview.marker !== preview.marker
              ),
              { preview, state, error }
            ].slice(-100)
          }
        }
      ])
    const item = await this.linked(preview.workItemId)
    if (
      !item.externalTask.deliveries?.some(
        (outcome) => outcome.preview.marker === preview.marker && outcome.state === 'posted'
      )
    ) {
      await record('uncertain', null)
      try {
        // Scans existing comments for the marker, so an uncertain retry cannot duplicate it.
        await postOnce.call(this.client, preview.taskId, preview.text, preview.marker)
      } catch (error) {
        await record(
          'uncertain',
          error instanceof Error ? error.message.slice(0, 500) : 'Delivery comment failed.'
        )
        throw error
      }
      await record('posted', null)
    }
    if (!preview.status || preview.status === item.externalTask.status) return
    const task = item.externalTask
    const description = task.confirmedDescription ?? item.description
    await this.edit({
      action: 'edit',
      workItemId: item.id,
      association: { taskId: task.id, accountId: task.accountId, listId: task.listId },
      baseline: { name: item.name, description, status: task.status },
      name: item.name,
      description,
      status: preview.status
    })
  }

  async resolveScope(
    workItemId: string,
    detectedAt: string,
    resolution: 'dismiss' | 'attachToIdea' | 'followUp'
  ): Promise<void> {
    const result = await this.persistence.update((state) => {
      const item = state.workItems.find(({ id }) => id === workItemId)
      const proposal = item?.externalTask?.vendor === 'clickup' && item.externalTask.pendingScope
      if (!item?.externalTask || !proposal || proposal.detectedAt !== detectedAt)
        throw new ClickUpError('The ClickUp description changed again. Review the current change.')
      const resolved: WorkItemData = {
        ...item,
        externalTask: { ...item.externalTask, pendingScope: undefined }
      }
      let { ideas, workItems } = state
      workItems = workItems.map((current) => (current.id === item.id ? resolved : current))
      if (resolution === 'attachToIdea') {
        const idea = ideas.find(({ id }) => id === item.executionInput?.ideaId)
        if (!idea)
          throw new ClickUpError(
            'Only Work Items created from an Idea can amend its specification.'
          )
        ideas = ideas.map((current) =>
          current.id === idea.id
            ? {
                ...current,
                scopeProposals: [
                  ...(current.scopeProposals ?? []),
                  {
                    id: randomUUID(),
                    workItemId: item.id,
                    taskUrl: item.externalTask!.url,
                    content: proposal.content,
                    acceptedRevisionId: proposal.acceptedRevisionId,
                    detectedAt
                  }
                ],
                updatedAt: new Date().toISOString()
              }
            : current
        )
      } else if (resolution === 'followUp') {
        if (item.executionInput)
          throw new ClickUpError(
            'Attach the change to its Idea; the specification impact review creates follow-up work.'
          )
        workItems = [
          ...workItems,
          {
            id: randomUUID(),
            projectId: item.projectId,
            name: `Follow-up: ${item.name}`.slice(0, 200),
            description: proposal.content,
            assistanceMode: true,
            ordering:
              Math.max(
                -1,
                ...workItems
                  .filter(({ projectId }) => projectId === item.projectId)
                  .map(({ ordering }) => ordering)
              ) + 1,
            timeline: [
              createWorkItemTimelineEntry({
                type: 'work_item_created',
                description: `Follow-up created from a reviewed ClickUp description change on ${item.externalTask.url}.`
              })
            ],
            promotion: null,
            manualPlanningResult: null,
            workspace: null,
            implementationRuns: [],
            reviewRuns: []
          }
        ]
      }
      return { ok: true, value: { ...state, ideas, workItems } }
    })
    if (!result.ok) throw new ClickUpError(result.error.message)
  }
}
