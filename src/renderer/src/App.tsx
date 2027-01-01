import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useConversationDetails } from './components/conversations/useConversationDetails'
import type { Conversation } from '../../shared/conversations'
import type { ContextChip } from '../../shared/contextChips'
import { ConversationNavigationContext } from './components/conversations/conversationNavigationContext'
import { ContextSourceNavigationContext } from './components/conversations/contextSourceNavigation'
import { workbenchCommands } from './components/workbench/WorkbenchCommands'
import { useReportDiagnosticContext } from './components/diagnostics/useReportDiagnosticContext'
import { DismissibleErrorNotice } from './components/GlobalNoticeStack'
import { ModelRecommendationPrompt } from './components/settings/ModelRecommendationPrompt'
import { OpenPlaceProvider } from './components/navigation/OpenPlaceProvider'
import { useOpenPlace, type OpenPlace } from './components/navigation/placeContext'
import { CaptureIdeaProvider } from './components/ideas/capture/CaptureIdeaProvider'
import { ImportButton, ImportProjectsModal } from './components/projects/ImportProjectsModal'
import { getProjectColorSwatches } from './components/projects/getProjectColorSwatches'
import { NewProjectModal, type ProjectCreationDraft } from './components/projects/NewProjectModal'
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
import { useWindowFocus } from './app/useWindowFocus'
import { useReportWindowViews } from './app/useWindowList'
import { useTabCommands } from './components/workbench/useTabCommands'
import { useWorkbenchTabKeyboard } from './components/workbench/useWorkbenchTabKeyboard'
import { WorkbenchLayout } from './app/WorkbenchLayout'
import { WorkbenchEditors } from './components/workbench/WorkbenchEditors'
import { WorkbenchNavigation } from './app/WorkbenchNavigation'
import { workbenchSupportingSections } from './app/workbenchSupportingSections'
import { WorkbenchTabContent } from './app/WorkbenchTabContent'
import { TransferNotices } from './components/workbench/TransferNotice'
import { CloseDraftsDialog } from './components/workbench/CloseDraftsDialog'
import { UnkeptDraftModal } from './components/workbench/UnkeptDraftModal'
import { UnsavedTabModal } from './components/workbench/UnsavedTabModal'
import { GitHubProjectSync } from './integrations/github/GitHubProjectSync'
import { TaskSourceNotices } from './integrations/taskSources/TaskSourceNotices'
import { TaskSourceContext } from './integrations/taskSources/taskSourceContext'
import type { WorkbenchTabs } from './components/workbench/useWorkbenchTabs'
import { activeTabId } from './models/workbenchTabs'

function openContextSourceTab(tabs: WorkbenchTabs, openPlace: OpenPlace, chip: ContextChip): void {
  const fromTab = activeTabId(tabs.getSession()) ?? undefined
  const { source } = chip
  if (chip.kind === 'terminal') {
    const terminalCommand = workbenchCommands.getSnapshot('view.terminal')
    if (terminalCommand?.enabled) {
      if (!terminalCommand.checked) workbenchCommands.execute('view.terminal')
      return
    }
    if (source.workItemId)
      tabs.open({ kind: 'workItem', entityId: source.workItemId }, true, fromTab)
    else if (source.projectId)
      tabs.open({ kind: 'project', entityId: source.projectId }, true, fromTab)
    requestAnimationFrame(() => {
      if (!workbenchCommands.getSnapshot('view.terminal')?.checked)
        workbenchCommands.execute('view.terminal')
    })
    return
  }
  if (source.conversationId && source.turnId && source.messageId) {
    void openPlace({
      kind: 'message',
      conversationId: source.conversationId,
      turnId: source.turnId,
      messageId: source.messageId
    })
    return
  }
  if (chip.kind === 'codeComment' && source.projectId && chip.parts[0]?.path) {
    void openPlace({
      kind: 'fileLine',
      projectId: source.projectId,
      workItemId: source.workItemId ?? null,
      path: chip.parts[0].path,
      line: chip.parts[0].startLine ?? null
    })
    return
  }
  if (source.conversationId) {
    tabs.open(
      {
        kind: 'conversation',
        entityId: source.conversationId,
        projectId: source.projectId ?? null
      },
      true,
      fromTab
    )
    return
  }
  if (source.workItemId) tabs.open({ kind: 'workItem', entityId: source.workItemId }, true, fromTab)
  else if (source.projectId)
    tabs.open({ kind: 'project', entityId: source.projectId }, true, fromTab)
}

function ContextSourceProvider({
  tabs,
  children
}: {
  tabs: WorkbenchTabs
  children: ReactNode
}): React.JSX.Element {
  const openPlace = useOpenPlace()
  const latest = useRef({ tabs, openPlace })
  useLayoutEffect(() => {
    latest.current = { tabs, openPlace }
  }, [tabs, openPlace])
  const openContextSource = useCallback((chip: ContextChip): void => {
    openContextSourceTab(latest.current.tabs, latest.current.openPlace, chip)
  }, [])
  return (
    <ContextSourceNavigationContext.Provider value={openContextSource}>
      {children}
    </ContextSourceNavigationContext.Provider>
  )
}

function hasActiveTabRun(workbench: Workbench): boolean {
  const { tab, workItem } = activeContext(workbench)
  const activeConversationId = tab?.content.kind === 'conversation' ? tab.content.entityId : null
  const activeConversation = activeConversationId
    ? workbench.conversations.conversations.find(({ id }) => id === activeConversationId)
    : undefined
  if (activeConversation?.status === 'starting' || activeConversation?.status === 'active')
    return true
  return (
    !!workItem &&
    workbench.conversations.conversations.some(
      (entry) =>
        entry.workItemId === workItem.id &&
        (entry.status === 'starting' || entry.status === 'active')
    )
  )
}

function TabLayout({
  workbench,
  newProjectOpen,
  onNewProject,
  onImport
}: {
  workbench: Workbench
  newProjectOpen: boolean
  onImport: () => void
  onNewProject: () => void
}): React.JSX.Element {
  useEntityCommands(workbench, onNewProject)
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
      activeWorkItem={Boolean(workItem)}
      runningAgent={hasActiveTabRun(workbench)}
      supportingContextKey={viewId ?? 'empty'}
      supportingSections={sections}
      hasContent={ready && !!tabs.session.tabs.length}
      windowState={tabs}
      restored={tabs.loaded || !!tabs.error}
      navigation={
        <WorkbenchNavigation
          workbench={workbench}
          newProjectOpen={newProjectOpen}
          onNewProject={onNewProject}
        />
      }
    >
      {ready && !tabs.session.tabs.length && (
        <div className="relative">
          <div className="absolute inset-x-0 top-12 z-10 flex justify-center">
            <ImportButton onClick={onImport} />
          </div>
        </div>
      )}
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

type ProjectDialog = 'new' | 'import' | ProjectCreationDraft | null
function isNewProjectOpen(dialog: ProjectDialog): boolean {
  return dialog !== null && dialog !== 'import'
}

function ProjectDialogs({
  dialog,
  setDialog,
  projects,
  tabs
}: {
  dialog: ProjectDialog
  setDialog: (dialog: ProjectDialog) => void
  projects: Workbench['projects']
  tabs: Workbench['tabs']
}): React.JSX.Element {
  const close = (): void => setDialog(null)
  const openImport = (): void => setDialog('import')
  const draft = dialog && typeof dialog === 'object' ? dialog : undefined
  return (
    <>
      <NewProjectModal
        opened={isNewProjectOpen(dialog)}
        onClose={close}
        draft={draft}
        onImport={openImport}
        onCreateProject={(request) =>
          projects.createProject(request, (entityId) => {
            if (request.newRepositoryName) tabs.open({ kind: 'project', entityId }, true)
          })
        }
      />
      {dialog === 'import' && (
        <ImportProjectsModal
          projects={projects}
          onClose={close}
          onChoose={(folder) =>
            setDialog({
              name: folder.split(/[\\/]/).pop() ?? '',
              description: '',
              color: getProjectColorSwatches()[0],
              repository: { location: folder, createNew: false, customName: null }
            })
          }
        />
      )}
    </>
  )
}

export default function App(): React.JSX.Element {
  const workbench = useWorkbench()
  const [dialog, setDialog] = useState<ProjectDialog>(null)
  const newProjectOpen = isNewProjectOpen(dialog)
  const openNewProject = (): void => setDialog('new')
  const openImport = (): void => setDialog('import')
  const { tabs, conversations, projects } = workbench
  useWorkbenchTabKeyboard(tabs)
  useTabCommands(tabs)
  useReportWindowViews(workbench)
  useWindowFocus(workbench.ready, tabs)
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
          <ContextSourceProvider tabs={tabs}>
            <CaptureIdeaProvider projects={projects.projects} tabs={tabs}>
              <TabLayout
                workbench={workbench}
                newProjectOpen={newProjectOpen}
                onNewProject={openNewProject}
                onImport={openImport}
              />
            </CaptureIdeaProvider>
          </ContextSourceProvider>
        </OpenPlaceProvider>
      </ConversationNavigationContext.Provider>
      <ProjectDialogs dialog={dialog} setDialog={setDialog} projects={projects} tabs={tabs} />
      <UnsavedTabModal tabs={tabs} />
      <UnkeptDraftModal tabs={tabs} />
      <CloseDraftsDialog tabs={tabs} title={(tab) => tabTitle(tab, workbench)} />
      <WorkbenchNotices workbench={workbench} />
      <GitHubProjectSync projectIds={openProjectIds(workbench)} />
      <ModelRecommendationPrompt />
    </>
  )
}
