import { activeTabId } from '../models/workbenchTabs'
import { useCaptureIdea } from '../components/ideas/capture/useCaptureIdea'
import { useWorkbenchCommands } from '../components/workbench/useWorkbenchCommands'
import { activeContext, type Workbench } from './useWorkbench'

/** Menu commands that create or open the entities of the focused Project. */
export function useEntityCommands(workbench: Workbench, onNewProject: () => void): void {
  const { tabs, ready } = workbench
  const captureIdea = useCaptureIdea()
  const projectId = activeContext(workbench).project?.id
  const openIdeas = (): void => tabs.open({ kind: 'ideas', entityId: 'all' }, true)
  const openProject = (): void => {
    if (projectId) tabs.open({ kind: 'project', entityId: projectId }, true)
  }
  useWorkbenchCommands([
    { id: 'file.newProject', enabled: ready, run: onNewProject },
    { id: 'file.newIdea', enabled: ready, run: () => captureIdea() },
    {
      id: 'file.newConversation',
      enabled: ready && !!projectId,
      run: () => {
        if (projectId) tabs.open({ kind: 'conversation', entityId: null, projectId }, true)
      }
    },
    {
      id: 'file.newWorkItem',
      enabled: ready && !!projectId,
      run: () => {
        openProject()
        tabs.setSession((current) => ({
          ...current,
          tabs: current.tabs.map((tab) =>
            tab.id === activeTabId(current)
              ? { ...tab, values: { ...tab.values, 'creating-work-item': true } }
              : tab
          )
        }))
      }
    },
    { id: 'go.ideas', enabled: ready, run: openIdeas },
    { id: 'go.inbox', enabled: ready, run: () => tabs.open({ kind: 'inbox' }, true) },
    {
      id: 'go.dailyBriefing',
      enabled: ready,
      run: () => tabs.open({ kind: 'dailyBriefing' }, true)
    },
    { id: 'go.project', enabled: !!projectId, run: openProject }
  ])
}
