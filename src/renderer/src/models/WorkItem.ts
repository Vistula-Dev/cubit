import type { ExecutionInput } from '../../../shared/executionInput.ts'
import type { ImplementationRun } from '../../../shared/implementationRuns.ts'
import type { ExternalTask } from '../../../shared/taskSources'
import { getWorkItemLifecycle, type WorkItemLifecycle } from '../../../shared/workItemLifecycle.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../shared/workItemTimeline.ts'
import type { ConversationPromotion, WorkItemWorkspace } from '../../../shared/projects.ts'

export type { WorkItemLifecycle }

export class WorkItem {
  public readonly id: string
  public readonly projectId: string
  public name: string
  public description: string
  public assistanceMode: boolean
  public ordering: number
  public readonly promotion: ConversationPromotion | null
  public readonly workspace: WorkItemWorkspace | null
  public readonly implementationRuns: readonly ImplementationRun[]
  public readonly sourceSpecification?: { ideaId: string; revisionId: string }
  public readonly executionInput?: ExecutionInput
  public readonly externalTask?: ExternalTask
  private readonly timelineEntries: WorkItemTimelineEntry[]

  constructor(
    projectId: string,
    name: string,
    description: string,
    assistanceMode: boolean,
    ordering: number,
    id: string = crypto.randomUUID(),
    timeline?: readonly WorkItemTimelineEntry[],
    promotion: ConversationPromotion | null = null,
    workspace: WorkItemWorkspace | null = null,
    implementationRuns: readonly ImplementationRun[] = [],
    externalTask?: ExternalTask,
    sourceSpecification?: { ideaId: string; revisionId: string },
    executionInput?: ExecutionInput
  ) {
    this.id = id
    this.projectId = projectId
    this.name = name
    this.description = description
    this.assistanceMode = assistanceMode
    this.ordering = ordering
    this.promotion = promotion
    this.workspace = workspace
    this.implementationRuns = implementationRuns
    this.externalTask = externalTask
    this.sourceSpecification = executionInput
      ? { ideaId: executionInput.ideaId, revisionId: executionInput.specificationRevisionId }
      : sourceSpecification
    this.executionInput = executionInput
    this.timelineEntries = timeline?.length
      ? timeline.map((entry) => structuredClone(entry))
      : [
          createWorkItemTimelineEntry({
            type: 'work_item_created',
            description: 'Work Item created.'
          })
        ]
  }

  static create(
    projectId: string,
    name: string,
    description: string,
    assistanceMode: boolean,
    ordering: number
  ): WorkItem {
    return new WorkItem(projectId, name, description, assistanceMode, ordering)
  }

  edit(name: string, description: string, assistanceMode: boolean): void {
    this.name = name
    this.description = description
    if (this.lifecycleState === 'draft') this.assistanceMode = assistanceMode
  }

  setOrdering(ordering: number): void {
    this.ordering = ordering
  }

  get timeline(): readonly WorkItemTimelineEntry[] {
    return structuredClone(this.timelineEntries)
  }

  get lifecycleState(): WorkItemLifecycle {
    return getWorkItemLifecycle(this.timelineEntries, this.implementationRuns)
  }

  recordTimelineEntry(input: WorkItemTimelineEntryInput): WorkItemTimelineEntry {
    const entry = createWorkItemTimelineEntry(input)
    this.timelineEntries.push(entry)
    return structuredClone(entry)
  }
}
