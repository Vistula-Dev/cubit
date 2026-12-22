import { activeTabId } from '../models/workspaceTabs'
import { useWorkbenchCommands } from '../components/workbench/useWorkbenchCommands'
import { activeContext, type Workspace } from './useWorkspace'

/** Menu commands that create or open the entities of the focused Project. */
export function useEntityCommands(workspace: Workspace, onNewProject: () => void): void {
  const { tabs, ready } = workspace
  const projectId = activeContext(workspace).project?.id
  const openIdeas = (): void => tabs.open({ kind: 'ideas', entityId: 'all' }, true)
  const openProject = (): void => {
    if (projectId) tabs.open({ kind: 'project', entityId: projectId }, true)
  }
  useWorkbenchCommands([
    { id: 'file.newProject', enabled: ready, run: onNewProject },
    { id: 'file.newIdea', enabled: ready, run: openIdeas },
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
    { id: 'go.project', enabled: !!projectId, run: openProject }
  ])
}
