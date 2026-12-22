import { toWorkItem, type WorkItem } from '../../src/renderer/src/models/WorkItem.ts'
import { workItemSchema } from '../../src/shared/projects.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../src/shared/workItems/workItemTimeline.ts'

/** A Work Item as the renderer receives it, with these entries after its creation. */
export function workItem(
  fields: { name?: string; assistanceMode?: boolean; ordering?: number } = {},
  ...entries: WorkItemTimelineEntryInput[]
): WorkItem {
  return toWorkItem(
    workItemSchema.parse({
      id: crypto.randomUUID(),
      projectId: crypto.randomUUID(),
      name: 'Work Item',
      description: '',
      assistanceMode: false,
      ordering: 0,
      ...fields,
      timeline: [
        { type: 'work_item_created' as const, description: 'Work Item created.' },
        ...entries
      ].map((entry) => createWorkItemTimelineEntry(entry))
    })
  )
}
