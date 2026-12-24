import type { ProjectService } from '../../src/main/projects/ProjectService.ts'
import type { WorkItemData } from '../../src/shared/projects.ts'

export async function readWorkItems(projects: ProjectService): Promise<WorkItemData[]> {
  const reply = await projects.request({ action: 'state' })
  if (!reply.ok) throw new Error(reply.error)
  return reply.workItems
}
