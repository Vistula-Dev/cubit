import { userMessage } from '../../UserFacingError.ts'
import {
  clickUpRequestSchema,
  type ClickUpReply,
  type ClickUpRequest
} from '../../../shared/integrations/clickup/contracts.ts'
import type { PublicationPreview } from '../../../shared/integrations/taskSources/publication.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { PersistedAppState, PersistenceService } from '../../persistence/PersistenceService.ts'
import { clickUpSource } from '../taskSources/TaskSourceDescriptor.ts'
import { TaskSourceService } from '../taskSources/TaskSourceService.ts'
import type { ClickUpClient } from './ClickUpClient.ts'
import type { ClickUpCredentials } from './ClickUpCredentials.ts'
import { ClickUpDelivery } from './ClickUpDelivery.ts'

/** ClickUp as a task source, with its account and the delivery of accepted work to its tasks. */
export class ClickUpService {
  private readonly credentials: ClickUpCredentials
  private readonly client: ClickUpClient
  private readonly tracking: TaskSourceService
  private readonly delivery: ClickUpDelivery

  constructor(
    persistence: PersistenceService,
    credentials: ClickUpCredentials,
    client: ClickUpClient,
    changed: () => void = () => {},
    pullRequest: (item: WorkItemData) => Promise<string | null> = async () => null
  ) {
    this.credentials = credentials
    this.client = client
    this.tracking = new TaskSourceService(
      clickUpSource,
      persistence,
      credentials,
      client,
      changed,
      pullRequest
    )
    this.delivery = new ClickUpDelivery(persistence, credentials, client, pullRequest, (command) =>
      this.tracking.edit(command)
    )
  }

  request<Request extends ClickUpRequest>(input: Request): Promise<ClickUpReply<Request['action']>>
  request(input: unknown): Promise<ClickUpReply>
  async request(input: unknown): Promise<ClickUpReply> {
    const parsed = clickUpRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid ClickUp request.' }
    try {
      return await this.answer(parsed.data)
    } catch (error) {
      return { ok: false, error: userMessage(error, 'ClickUp operation failed.') }
    }
  }

  private async answer(command: ClickUpRequest): Promise<ClickUpReply> {
    const { tracking, delivery } = this
    switch (command.action) {
      case 'connect':
        return tracking.apply(async () => {
          const account = await this.client.account(command.token)
          await this.credentials.save(command.token, account)
        })
      case 'disconnect':
        return tracking.apply(() => this.credentials.save(null, null))
      case 'publish':
        return tracking.apply(() => this.publish(command.previews))
      case 'publishDependencies':
        return tracking.apply(() => delivery.publishDependencies(command.projectId))
      case 'previewDelivery':
        return tracking.exclusive(async () => {
          const deliveryPreview = await delivery.previewDelivery(command.workItemId, command.status)
          return { ...(await tracking.snapshot()), deliveryPreview }
        })
      case 'publishDelivery':
        return tracking.apply(() => delivery.publishDelivery(command.preview))
      case 'resolveScope':
        return tracking.apply(() =>
          delivery.resolveScope(command.workItemId, command.detectedAt, command.resolution)
        )
      default:
        return tracking.answer(command)
    }
  }

  private async publish(previews: PublicationPreview[]): Promise<void> {
    await this.tracking.publish(previews)
    for (const projectId of new Set(previews.map(({ projectId }) => projectId)))
      // Edge outcomes are persisted per edge; missing edges stay retryable.
      await this.delivery.publishDependencies(projectId).catch(() => undefined)
  }

  state(): Promise<PersistedAppState> {
    return this.tracking.state()
  }
  refresh(scope?: { projectId?: string; workItemId?: string }): Promise<void> {
    return this.tracking.refresh(scope)
  }
  prepareTaskForExecution(id: string): Promise<void> {
    return this.tracking.prepareTaskForExecution(id)
  }
  close(): Promise<void> {
    return this.tracking.close()
  }
}
