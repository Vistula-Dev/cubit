import { useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Conversation } from '../../shared/conversations'
import { ConversationNavigationContext } from './components/conversations/conversationNavigationContext'
import { useReportDiagnosticContext } from './components/diagnostics/useReportDiagnosticContext'
import { DismissibleErrorNotice } from './components/GlobalNoticeStack'
import { NewProjectModal } from './components/projects/NewProjectModal'
import type { SupportingPanelSection } from './components/workspace/supportingPanelContext'
import {
  activeContext,
  tabTitle,
  useIdeaSections,
  useWorkspace,
  type Workspace
} from './components/workspace/useWorkspace'
import { useWorkspaceCommands } from './components/workspace/useWorkspaceCommands'
import { useWorkspaceMenuCommands } from './components/workspace/useWorkspaceMenuCommands'
import { useWorkspaceTabKeyboard } from './components/workspace/useWorkspaceTabKeyboard'
import { WorkbenchLayout } from './components/workspace/WorkbenchLayout'
import { WorkspaceEditors } from './components/workspace/WorkspaceEditors'
import { WorkspaceNavigation } from './components/sidebar/WorkspaceNavigation'
import { WorkspaceRecordsContext } from './components/workspace/workspaceRecordsContext'
import { workspaceSupportingSections } from './components/workspace/workspaceSupportingSections'
import { WorkspaceTabContent } from './components/workspace/WorkspaceTabContent'
import { UnsavedTabModal } from './components/workspace/WorkspaceTabs'
import { TaskSourceNotices } from './integrations/taskSources/TaskSourceNotices'
import { TaskSourceContext } from './integrations/taskSources/TaskSourceContext'
import { activeTabId } from './models/workspaceTabs'

function WorkspaceLayout({
  workspace,
  newProjectOpen,
  onNewProject
}: {
  workspace: Workspace
  newProjectOpen: boolean
  onNewProject: () => void
}): React.JSX.Element {
  const [ideaSections, registerIdeaSections] = useIdeaSections()
  const { projects, conversations, tabs, ready } = workspace
  const { tab, viewId, project, workItem } = activeContext(workspace)
  const sections: SupportingPanelSection[] =
    tab?.content.kind === 'idea'
      ? (ideaSections[viewId!] ?? [])
      : workspaceSupportingSections({
          tab,
          projects: projects.projects,
          workItems: projects.workItems,
          conversations: conversations.conversations,
          onOpenWorkItem: ({ id }) => tabs.open({ kind: 'workItem', entityId: id }, true)
        })
  return (
    <WorkbenchLayout
      context={tab ? tabTitle(tab, workspace) : 'Workspace'}
      terminalScope={
        project ? { projectId: project.id, workItemId: workItem?.id ?? null } : undefined
      }
      supportingContextKey={viewId ?? 'empty'}
      supportingSections={sections}
      hasContent={ready && !!tabs.session.tabs.length}
      navigation={
        <WorkspaceNavigation
          workspace={workspace}
          newProjectOpen={newProjectOpen}
          onNewProject={onNewProject}
        />
      }
    >
      {ready && (
        <WorkspaceEditors tabs={tabs} title={(entry) => tabTitle(entry, workspace)}>
          {(entry, inner) => (
            <WorkspaceTabContent
              tab={entry}
              inner={inner}
              workspace={workspace}
              onIdeaSections={registerIdeaSections}
            />
          )}
        </WorkspaceEditors>
      )}
    </WorkbenchLayout>
  )
}

function WorkspaceNotices({ workspace }: { workspace: Workspace }): React.JSX.Element {
  useReportDiagnosticContext(activeContext(workspace).workItem?.id)
  return (
    <>
      <DismissibleErrorNotice
        message={workspace.projects.error ?? workspace.conversations.error ?? workspace.tabs.error}
        dismissLabel="Dismiss workspace error"
      />
      <TaskSourceNotices />
      <TaskSourceContext.Provider value="github">
        <TaskSourceNotices />
      </TaskSourceContext.Provider>
    </>
  )
}

export default function App(): React.JSX.Element {
  const workspace = useWorkspace()
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const openNewProject = (): void => setNewProjectOpen(true)
  const { tabs, conversations, projects } = workspace
  useWorkspaceTabKeyboard(tabs)
  useWorkspaceMenuCommands(tabs)
  useWorkspaceCommands(workspace, openNewProject)
  const openConversation = (conversation: Conversation): void => {
    // The tab closes itself unless its Conversation is already listed.
    flushSync(() => conversations.remember(conversation))
    tabs.open(
      { kind: 'conversation', entityId: conversation.id, projectId: conversation.projectId },
      true,
      activeTabId(tabs.getSession()) ?? undefined
    )
  }
  const records = useMemo(
    () => ({ conversations: conversations.conversations, workItems: projects.workItems }),
    [conversations.conversations, projects.workItems]
  )
  return (
    <WorkspaceRecordsContext.Provider value={records}>
      <ConversationNavigationContext.Provider value={openConversation}>
        <WorkspaceLayout
          workspace={workspace}
          newProjectOpen={newProjectOpen}
          onNewProject={openNewProject}
        />
      </ConversationNavigationContext.Provider>
      <NewProjectModal
        opened={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreateProject={projects.createProject}
      />
      <UnsavedTabModal tabs={tabs} />
      <WorkspaceNotices workspace={workspace} />
    </WorkspaceRecordsContext.Provider>
  )
}
