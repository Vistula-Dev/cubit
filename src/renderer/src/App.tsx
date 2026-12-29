import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useConversationDetails } from './components/conversations/useConversationDetails'
import type { Conversation } from '../../shared/conversations'
import { ConversationNavigationContext } from './components/conversations/conversationNavigationContext'
import { useReportDiagnosticContext } from './components/diagnostics/useReportDiagnosticContext'
import { DismissibleErrorNotice } from './components/GlobalNoticeStack'
import { ModelRecommendationPrompt } from './components/settings/ModelRecommendationPrompt'
import { OpenPlaceProvider } from './components/navigation/OpenPlaceProvider'
import { NewProjectModal } from './components/projects/NewProjectModal'
import type { SupportingPanelSection } from './components/workbench/supportingPanelContext'
import {
  activeContext,
  openProjectIds,
  tabIconColor,
  tabTitle,
  useIdeaSections,
  useWorkbench,
  type Workbench
} from './app/useWorkbench'
import { useEntityCommands } from './app/useEntityCommands'
import { useTabCommands } from './components/workbench/useTabCommands'
import { useWorkbenchTabKeyboard } from './components/workbench/useWorkbenchTabKeyboard'
import { WorkbenchLayout } from './app/WorkbenchLayout'
import { WorkbenchEditors } from './components/workbench/WorkbenchEditors'
import { WorkbenchNavigation } from './app/WorkbenchNavigation'
import { workbenchSupportingSections } from './app/workbenchSupportingSections'
import { WorkbenchTabContent } from './app/WorkbenchTabContent'
import { TransferNotices } from './components/workbench/TransferNotice'
import { UnsavedTabModal } from './components/workbench/UnsavedTabModal'
import { GitHubProjectSync } from './integrations/github/GitHubProjectSync'
import { TaskSourceNotices } from './integrations/taskSources/TaskSourceNotices'
import { TaskSourceContext } from './integrations/taskSources/taskSourceContext'
import { activeTabId } from './models/workbenchTabs'

function TabLayout({
  workbench,
  newProjectOpen,
  onNewProject
}: {
  workbench: Workbench
  newProjectOpen: boolean
  onNewProject: () => void
}): React.JSX.Element {
  const [ideaSections, registerIdeaSections] = useIdeaSections()
  const { projects, tabs, ready } = workbench
  const { tab, viewId, project, workItem } = activeContext(workbench)
  const [conversation] = useConversationDetails(
    tab?.content.kind === 'conversation' && tab.content.entityId ? [tab.content.entityId] : []
  )
  const sections: SupportingPanelSection[] =
    tab?.content.kind === 'idea'
      ? (ideaSections[viewId!] ?? [])
      : workbenchSupportingSections({
          tab,
          conversation,
          projects: projects.projects,
          workItems: projects.workItems,

          onOpenWorkItem: ({ id }) => tabs.open({ kind: 'workItem', entityId: id }, true)
        })
  return (
    <WorkbenchLayout
      context={tab ? tabTitle(tab, workbench) : 'Workspace'}
      terminalScope={
        project ? { projectId: project.id, workItemId: workItem?.id ?? null } : undefined
      }
      supportingContextKey={viewId ?? 'empty'}
      supportingSections={sections}
      hasContent={ready && !!tabs.session.tabs.length}
      navigation={
        <WorkbenchNavigation
          workbench={workbench}
          newProjectOpen={newProjectOpen}
          onNewProject={onNewProject}
        />
      }
    >
      {ready && (
        <WorkbenchEditors
          key={workbench.viewsRevision}
          tabs={tabs}
          title={(entry) => tabTitle(entry, workbench)}
          iconColor={(entry) => tabIconColor(entry, workbench)}
        >
          {(entry, inner) => (
            <WorkbenchTabContent
              tab={entry}
              inner={inner}
              workbench={workbench}
              onIdeaSections={registerIdeaSections}
            />
          )}
        </WorkbenchEditors>
      )}
    </WorkbenchLayout>
  )
}

function WorkbenchNotices({ workbench }: { workbench: Workbench }): React.JSX.Element {
  useReportDiagnosticContext(activeContext(workbench).workItem?.id)
  return (
    <>
      <DismissibleErrorNotice
        message={workbench.projects.error ?? workbench.conversations.error ?? workbench.tabs.error}
        dismissLabel="Dismiss workbench error"
      />
      <TransferNotices tabs={workbench.tabs} title={(tab) => tabTitle(tab, workbench)} />
      <TaskSourceContext.Provider value="clickup">
        <TaskSourceNotices />
      </TaskSourceContext.Provider>
      <TaskSourceContext.Provider value="github">
        <TaskSourceNotices />
      </TaskSourceContext.Provider>
    </>
  )
}

export default function App(): React.JSX.Element {
  const workbench = useWorkbench()
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const openNewProject = (): void => setNewProjectOpen(true)
  const { tabs, conversations, projects } = workbench
  useWorkbenchTabKeyboard(tabs)
  useTabCommands(tabs)
  useEntityCommands(workbench, openNewProject)
  const latest = useRef({ conversations, tabs })
  useLayoutEffect(() => {
    latest.current = { conversations, tabs }
  }, [conversations, tabs])
  const openConversation = useCallback((conversation: Conversation): void => {
    const { conversations, tabs } = latest.current
    // The tab closes itself unless its Conversation is already listed.
    flushSync(() => conversations.remember(conversation))
    tabs.open(
      { kind: 'conversation', entityId: conversation.id, projectId: conversation.projectId },
      true,
      activeTabId(tabs.getSession()) ?? undefined
    )
  }, [])
  return (
    <>
      <ConversationNavigationContext.Provider value={openConversation}>
        <OpenPlaceProvider tabs={tabs} openConversation={openConversation}>
          <TabLayout
            workbench={workbench}
            newProjectOpen={newProjectOpen}
            onNewProject={openNewProject}
          />
        </OpenPlaceProvider>
      </ConversationNavigationContext.Provider>
      <NewProjectModal
        opened={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreateProject={projects.createProject}
      />
      <UnsavedTabModal tabs={tabs} />
      <WorkbenchNotices workbench={workbench} />
      <GitHubProjectSync projectIds={openProjectIds(workbench)} />
      <ModelRecommendationPrompt />
    </>
  )
}
