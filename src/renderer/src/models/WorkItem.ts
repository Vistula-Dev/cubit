export type WorkItemLifecycle =
  'draft' | 'planning' | 'implementing' | 'awaiting_publication_approval' | 'completed' | 'failed'

export class WorkItem {
  public readonly id = crypto.randomUUID()
  public readonly projectId: string
  public name: string
  public description: string
  public assistanceMode: boolean
  public lifecycleState: WorkItemLifecycle
  public ordering: number

  constructor(
    projectId: string,
    name: string,
    description: string,
    assistanceMode: boolean,
    lifecycleState: WorkItemLifecycle,
    ordering: number
  ) {
    this.projectId = projectId
    this.name = name
    this.description = description
    this.assistanceMode = assistanceMode
    this.lifecycleState = lifecycleState
    this.ordering = ordering
  }

  static create(
    projectId: string,
    name: string,
    description: string,
    assistanceMode: boolean,
    lifecycleState: WorkItemLifecycle,
    ordering: number
  ): WorkItem {
    return new WorkItem(projectId, name, description, assistanceMode, lifecycleState, ordering)
  }

  edit(name: string, description: string, assistanceMode: boolean): void {
    this.name = name
    this.description = description
    if (this.lifecycleState === 'draft') this.assistanceMode = assistanceMode
  }

  setLifecycleState(lifecycleState: WorkItemLifecycle): void {
    this.lifecycleState = lifecycleState
  }

  setOrdering(ordering: number): void {
    this.ordering = ordering
  }
}
