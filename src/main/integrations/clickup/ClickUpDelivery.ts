import { userMessage } from '../../UserFacingError.ts'
import { createHash, randomUUID } from 'node:crypto'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { ExternalTask } from '../../../shared/integrations/taskSources/externalTask.ts'
import {
  deliveryPreviewSchema,
  type DeliveryPreview,
  type DependencyLink
} from '../../../shared/integrations/taskSources/publication.ts'
import type { TaskEdit } from '../../../shared/integrations/taskSources/metadata.ts'
import {
  createWorkItemTimelineEntry,
  latestTimelineEntry
} from '../../../shared/workItemTimeline.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import type { PersistenceService } from '../../persistence/PersistenceService.ts'
import { nextOrdering } from '../../workItems/workItemCommands.ts'
import { TaskSourceError } from '../taskSources/TaskSourceError.ts'
import { isLinkedTo, type LinkedItem } from '../taskSources/externalTask.ts'
import type { TaskSourceCredentials } from '../taskSources/TaskSourceAdapter.ts'
import type { ClickUpClient } from './ClickUpClient.ts'

/**
 * Joins accepted local delivery to linked ClickUp tasks: blocker edges, reviewed delivery
 * evidence, and human resolution of changed remote descriptions. Remote values never change
 * accepted execution input.
 */
export class ClickUpDelivery {
  private readonly credentials: TaskSourceCredentials
  private readonly client: ClickUpClient
  private readonly pullRequest: (item: WorkItemData) => Promise<string | null>
  private readonly edit: (command: TaskEdit) => Promise<void>
  private readonly saved: SavedState

  constructor(
    persistence: PersistenceService,
    credentials: TaskSourceCredentials,
    client: ClickUpClient,
    pullRequest: (item: WorkItemData) => Promise<string | null>,
    edit: (command: TaskEdit) => Promise<void>
  ) {
    this.credentials = credentials
    this.client = client
    this.pullRequest = pullRequest
    this.edit = edit
    this.saved = new SavedState(persistence)
  }

  private updateItem(id: string, update: (item: LinkedItem) => WorkItemData): Promise<void> {
    return this.saved.updateItem(id, (item) => (isLinkedTo(item, 'clickup') ? update(item) : item))
  }
  private async account(): Promise<number> {
    const account = (await this.credentials.read()).account
    if (!account || (await this.client.account()).id !== account.id)
      throw new TaskSourceError('Reconnect the original ClickUp identity before continuing.')
    return account.id
  }
  private async linked(id: string): Promise<LinkedItem> {
    const item = await this.saved.item(id)
    if (!isLinkedTo(item, 'clickup'))
      throw new TaskSourceError('This Work Item is not linked to ClickUp.')
    return item
  }

  /** Links missing blocker edges whose tasks both exist remotely; each edge outcome is kept. */
  async publishDependencies(projectId: string): Promise<void> {
    const accountId = await this.account()
    const state = await this.saved.state()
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
      let existing: string[] | null = null
      for (const edge of edges) {
        try {
          // A previous attempt may have reached ClickUp without a usable response.
          existing ??= await this.client.dependencies(task.id)
          if (!existing.includes(edge.blockerTaskId))
            await this.client.addDependency(task.id, edge.blockerTaskId)
          outcomes.push({ ...edge, state: 'linked', error: null })
        } catch (error) {
          outcomes.push({
            ...edge,
            state: 'failed',
            error: userMessage(error, 'Dependency failed.')
          })
        }
      }
      await this.updateItem(item.id, (current) => ({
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
      }))
    }
  }

  async previewDelivery(workItemId: string, status: string | null): Promise<DeliveryPreview> {
    const accountId = await this.account()
    const state = await this.saved.state()
    const item = await this.linked(workItemId)
    if (item.externalTask.accountId !== accountId)
      throw new TaskSourceError('Reconnect the account that owns this ClickUp task.')
    const accepted = latestTimelineEntry(item.timeline, 'implementation_accepted')
    if (!accepted?.payload)
      throw new TaskSourceError('Accept an implementation before publishing delivery evidence.')
    const list = state.projects
      .find(({ id }) => id === item.projectId)
      ?.taskSource?.lists.find(({ id }) => id === item.externalTask.listId)
    if (status && !list?.statuses.includes(status))
      throw new TaskSourceError('Choose a status available in the connected List.')
    const checks = latestTimelineEntry(item.timeline, 'checks_complete')
    const pr = await this.pullRequest(item)
    const body = [
      '## Cubit delivery evidence',
      `Accepted result: commit \`${accepted.payload.commit.slice(0, 12)}\` — ${accepted.payload.message.split('\n')[0]}`,
      `Checks: ${checks ? `${checks.payload.successful} passed, ${checks.payload.failed} failed, ${checks.payload.cancelled} cancelled` : 'no completed check run recorded'}.`,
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
    const fresh = await this.previewDelivery(preview.workItemId, preview.status)
    if (JSON.stringify(fresh) !== JSON.stringify(preview))
      throw new TaskSourceError('Delivery evidence changed. Review the new preview.')
    const record = (state: 'uncertain' | 'posted', error: string | null): Promise<void> =>
      this.updateItem(preview.workItemId, (item) => ({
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
      }))
    const item = await this.linked(preview.workItemId)
    if (
      !item.externalTask.deliveries?.some(
        (outcome) => outcome.preview.marker === preview.marker && outcome.state === 'posted'
      )
    ) {
      await record('uncertain', null)
      try {
        // Scans existing comments for the marker, so an uncertain retry cannot duplicate it.
        await this.client.postOnce(preview.taskId, preview.text, preview.marker)
      } catch (error) {
        await record('uncertain', userMessage(error, 'Delivery comment failed.'))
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
    await this.saved.update((state) => {
      const item = state.workItems.find(({ id }) => id === workItemId)
      if (!item || !isLinkedTo(item, 'clickup'))
        throw new TaskSourceError('This Work Item is not linked to ClickUp.')
      const proposal = item.externalTask.pendingScope
      if (proposal?.detectedAt !== detectedAt)
        throw new TaskSourceError(
          'The ClickUp description changed again. Review the current change.'
        )
      const resolved: WorkItemData = {
        ...item,
        externalTask: { ...item.externalTask, pendingScope: undefined }
      }
      let { ideas, workItems } = state
      workItems = workItems.map((current) => (current.id === item.id ? resolved : current))
      if (resolution === 'attachToIdea') {
        const idea = ideas.find(({ id }) => id === item.executionInput?.ideaId)
        if (!idea)
          throw new TaskSourceError(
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
                    taskUrl: item.externalTask.url,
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
          throw new TaskSourceError(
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
            ordering: nextOrdering(
              workItems.filter(({ projectId }) => projectId === item.projectId)
            ),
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
      return { ...state, ideas, workItems }
    })
  }
}
