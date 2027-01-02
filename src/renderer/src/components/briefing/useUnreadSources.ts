import type { Project } from '../../../../shared/projects'
import { failedSyncs } from '../../integrations/github/failedSyncs'
import { useTaskSourceControls } from '../../integrations/taskSources/useTaskSourceControls'
import type { WorkItem } from '../../models/WorkItem'
import { useEntityList } from '../workbench/useEntityStore'

interface UnreadSources {
  yesterday: string[]
  today: string[]
}

/** Names what the briefing could not read, for each of its two parts. */
export function useUnreadSources({
  projects,
  workItems,
  inboxIncomplete,
  activeWorkUnavailable
}: {
  projects: Project[]
  workItems: WorkItem[]
  inboxIncomplete: boolean
  activeWorkUnavailable: boolean
}): UnreadSources {
  const failedProjects = useEntityList(failedSyncs)
  // Only ClickUp tasks have a due date.
  const clickUp = useTaskSourceControls('clickup')
  const inbox = inboxIncomplete ? ['the Inbox'] : []
  const gitHub = projects
    .filter((project) => failedProjects.some(({ id }) => id === project.id))
    .map(({ name }) => `GitHub for ${name}`)
  const tasksUnread =
    !!(clickUp.error || clickUp.snapshot?.refreshError) &&
    workItems.some(({ externalTask }) => externalTask?.vendor === 'clickup')
  return {
    yesterday: [...gitHub, ...inbox],
    today: [
      ...inbox,
      ...(tasksUnread ? ['ClickUp tasks'] : []),
      ...(activeWorkUnavailable ? ['running agents'] : [])
    ]
  }
}
