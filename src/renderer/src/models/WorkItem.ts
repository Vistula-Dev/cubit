import type { WorkItemData } from '../../../shared/projects.ts'
import {
  getWorkItemLifecycle,
  type WorkItemLifecycle
} from '../../../shared/workItems/workItemLifecycle.ts'

/** A saved Work Item with the state the interface derives from its history. */
export interface WorkItem extends WorkItemData {
  lifecycleState: WorkItemLifecycle
}

export function toWorkItem(data: WorkItemData): WorkItem {
  const { executionInput } = data
  return {
    ...data,
    sourceSpecification: executionInput
      ? { ideaId: executionInput.ideaId, revisionId: executionInput.specificationRevisionId }
      : data.sourceSpecification,
    lifecycleState: getWorkItemLifecycle(data.timeline, data.implementationRuns)
  }
}
