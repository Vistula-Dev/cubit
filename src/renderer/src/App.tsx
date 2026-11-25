import { TaskSourceContext } from './integrations/TaskSourceContext'
import { flushSync } from 'react-dom'
import { DiagnosticContext } from './components/DiagnosticNotice'
import { ModelRecommendationPrompt } from './components/ModelRecommendationPrompt'
import type { SupportingPanelSection } from './components/supportingPanelContext'
import { useWorkbenchCommands } from './components/useWorkbenchCommands'
import { useWorkspaceMenuCommands } from './components/useWorkspaceMenuCommands'
import { useIdeas, type IdeaState } from './utils/useIdeas'
import IdeaView from './views/IdeaView'
import IdeasView from './views/IdeasView'
import { ConversationNavigationContext } from './components/conversationNavigationContext'
import { ClickUpNotices } from './integrations/clickup/ClickUpNotices'
import { Project } from './models/Project'
import { type KanbanColumnId, type KanbanItemOrder } from './models/kanban'
import { WorkItem } from './models/WorkItem'
import { recordDifficultyEstimateRun, recordImplementationPlanRun } from './models/agentRuns'
import KanbanView from './views/KanbanView'
import ProjectEditorView from './views/ProjectEditorView'
import WorkItemView from './views/WorkItemView'
import WorkbenchLayout from './components/WorkbenchLayout'
import Sidebar from './components/Sidebar'
import { RenameConversationModal } from './components/RenameConversationModal'
import type { AgentRunSnapshot } from '../../shared/agentRuns'
import type { Conversation, ConversationModelTarget } from '../../shared/conversations'
import { useCallback, useEffect, useRef, useState } from 'react'
import ConversationView, { type ConversationSelection } from './views/ConversationView'
import type { CreateWorkItemRequest, ProjectReply, ProjectRequest } from '../../shared/projects'
import type { ProjectCheck } from '../../shared/checks'
import { NewProjectModal, type CreateProject } from './views/ProjectsView'
import { Stack, Text, Title } from '@mantine/core'
import { useWorkspaceTabs, type WorkspaceTabs } from './components/useWorkspaceTabs'
import { UnsavedTabModal } from './components/WorkspaceTabs'
import WorkspaceEditors from './components/WorkspaceEditors'
import { workspaceSupportingSections } from './components/workspaceSupportingSections'
import { activeTabId, pruneWorkspace, type WorkspaceTab } from './models/workspaceTabs'

interface AppState {
  agentRuns: AgentRunSnapshot[]
  cancelAgentRun: (runId: string) => void
  createProject: CreateProject
  createWorkItem: (request: CreateWorkItemRequest) => Promise<string | null>
  deleteProject: (project: Project) => Promise<void>
  deleteWorkItem: (workItem: WorkItem) => Promise<void>
  editProject: (
    project: Project,
    name: string,
    description: string,
    color: string,
    checks: ProjectCheck[],
    commitInstructions: string,
    standardsFiles: string[]
  ) => Promise<string | null>
  editWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => Promise<string | null>
  moveWorkItem: (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ) => Promise<void>
  resetWorkItem: (workItem: WorkItem) => Promise<void>
  refresh: () => Promise<void>
  projects: Project[]
  persistenceError: string | null
  isLoaded: boolean
  workItems: WorkItem[]
}

function useAppState(): AppState {
  const [projects, setProjects] = useState<Project[]>([])
  const [workItems, setWorkItems] = useState<WorkItem[]>([])
  const [isLoaded, setIsLoaded] = useState(false)
  const [persistenceError, setPersistenceError] = useState<string | null>(null)
  const [agentRuns, setAgentRuns] = useState<AgentRunSnapshot[]>([])
  const projectsRef = useRef(projects)
  const workItemsRef = useRef(workItems)

  const receiveAgentRun = useCallback(
    (snapshot: AgentRunSnapshot, implementationPlanTarget?: ConversationModelTarget): void => {
      const workItem = workItemsRef.current.find(({ id }) => id === snapshot.workItemId)
      if (!workItem) return
      setAgentRuns((current) => [
        ...current.filter(({ workItemId }) => workItemId !== snapshot.workItemId),
        snapshot
      ])
      const recorded =
        snapshot.kind === 'difficulty_estimate'
          ? recordDifficultyEstimateRun(workItem, snapshot)
          : recordImplementationPlanRun(workItem, snapshot, implementationPlanTarget)
      if (!recorded) return
      const nextWorkItems = [...workItemsRef.current]
      workItemsRef.current = nextWorkItems
      setWorkItems(nextWorkItems)
    },
    []
  )

  const applyReply = (reply: ProjectReply): boolean => {
    if (!reply.ok) {
      setPersistenceError(reply.error)
      return false
    }
    const nextProjects = reply.projects.map(
      ({
        id,
        name,
        description,
        color,
        repositoryLocation,
        checks,
        commitInstructions,
        standardsFiles
      }) =>
        new Project(
          name,
          description,
          color,
          repositoryLocation,
          id,
          checks,
          commitInstructions,
          standardsFiles
        )
    )
    const nextWorkItems = reply.workItems
      .filter(({ externalTask }) => !externalTask?.archived)
      .map(
        ({
          id,
          projectId,
          name,
          description,
          assistanceMode,
          ordering,
          timeline,
          promotion,
          workspace,
          implementationRuns,
          externalTask,
          sourceSpecification,
          executionInput
        }) =>
          new WorkItem(
            projectId,
            name,
            description,
            assistanceMode,
            ordering,
            id,
            timeline,
            promotion,
            workspace,
            implementationRuns,
            externalTask,
            sourceSpecification,
            executionInput
          )
      )
    projectsRef.current = nextProjects
    workItemsRef.current = nextWorkItems
    setProjects(nextProjects)
    setWorkItems(nextWorkItems)
    return true
  }

  const sendRequest = async (input: ProjectRequest): Promise<ProjectReply | null> => {
    try {
      const reply = await window.api.projects.request(input)
      if (reply.ok) applyReply(reply)
      return reply
    } catch {
      setPersistenceError('Project controls are unavailable. Open this application in Electron.')
      return null
    }
  }

  const sendCommand = async (input: ProjectRequest): Promise<void> => {
    await sendRequest(input)
  }
  useEffect(() => window.api.workspace.onProjectsChanged(applyReply), [])
  useEffect(
    () =>
      window.api.conversations.onEvent(({ conversation }) => {
        if (conversation.workItemId && conversation.status !== 'active')
          void window.api.projects
            .request({ action: 'state' })
            .then(applyReply)
            .catch(() => undefined)
      }),
    []
  )

  useEffect(() => {
    let isCurrent = true
    void window.api.projects
      .request({ action: 'state' })
      .then((result) => {
        if (!isCurrent) return
        if (!applyReply(result)) return
        setIsLoaded(true)
      })
      .catch(() => {
        if (isCurrent) setPersistenceError('Could not load persisted data.')
      })
    return () => {
      isCurrent = false
    }
  }, [])

  useEffect(() => {
    const unsubscribe = window.api.agentRuns.onEvent(receiveAgentRun)
    if (isLoaded)
      void window.api.agentRuns
        .request({ action: 'status' })
        .then(({ runs }) => runs.forEach((snapshot) => receiveAgentRun(snapshot)))
    return unsubscribe
  }, [isLoaded, receiveAgentRun])

  const createProject: CreateProject = async (request, onCreated) => {
    const reply = await sendRequest(request)
    if (reply?.ok && reply.project) onCreated?.(reply.project.id)
    return reply?.ok ? null : reply && !reply.ok ? reply.error : 'Project controls are unavailable.'
  }

  const editProject = (
    project: Project,
    name: string,
    description: string,
    color: string,
    checks: ProjectCheck[],
    commitInstructions: string,
    standardsFiles: string[]
  ): Promise<string | null> =>
    sendRequest({
      action: 'edit',
      projectId: project.id,
      name,
      description,
      color,
      checks,
      commitInstructions,
      standardsFiles
    }).then((reply) =>
      reply?.ok ? null : reply && !reply.ok ? reply.error : 'Project controls are unavailable.'
    )

  const deleteProject = async (project: Project): Promise<void> => {
    const reply = await sendRequest({ action: 'delete', projectId: project.id })
    if (!reply?.ok) {
      if (reply) setPersistenceError(reply.error)
      return
    }
    await Promise.all(
      workItems
        .filter(({ projectId }) => projectId === project.id)
        .map(({ id: workItemId }) =>
          window.api.agentRuns.request({ action: 'discard', workItemId })
        )
    )
  }

  const deleteWorkItem = async (workItem: WorkItem): Promise<void> => {
    await window.api.agentRuns.request({ action: 'discard', workItemId: workItem.id })
    const reply = await sendRequest({ action: 'deleteWorkItem', workItemId: workItem.id })
    if (reply && !reply.ok) setPersistenceError(reply.error)
  }

  const createWorkItem = (request: CreateWorkItemRequest): Promise<string | null> =>
    sendRequest(request).then((reply) =>
      reply?.ok ? null : reply && !reply.ok ? reply.error : 'Project controls are unavailable.'
    )

  const editWorkItem = (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ): Promise<string | null> =>
    sendRequest({
      action: 'editWorkItem',
      workItemId: workItem.id,
      name,
      description,
      assistanceMode
    }).then((reply) =>
      reply?.ok ? null : reply && !reply.ok ? reply.error : 'Project controls are unavailable.'
    )

  const moveWorkItem = (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ): Promise<void> => {
    const lifecycleState = (
      {
        backlog: 'draft',
        planning: 'planning',
        running: 'implementing',
        review: 'review',
        done: 'completed'
      } as const
    )[columnId]
    const workItem = workItems.find(({ id }) => id === workItemId)
    if (!workItem || workItem.assistanceMode) return Promise.resolve()

    return sendCommand({
      action: 'moveWorkItem',
      workItemId,
      lifecycleState,
      itemOrder
    })
  }

  const resetWorkItem = async (workItem: WorkItem): Promise<void> => {
    await window.api.agentRuns.request({ action: 'discard', workItemId: workItem.id })
    setAgentRuns((current) => current.filter(({ workItemId }) => workItemId !== workItem.id))
    await sendCommand({ action: 'resetWorkItem', workItemId: workItem.id })
  }

  const cancelAgentRun = (runId: string): void => {
    void window.api.agentRuns
      .request({ action: 'cancel', runId })
      .then(({ runs }) => runs.forEach((snapshot) => receiveAgentRun(snapshot)))
  }

  const refresh = (): Promise<void> => sendCommand({ action: 'state' })

  return {
    agentRuns,
    cancelAgentRun,
    createProject,
    createWorkItem,
    deleteProject,
    deleteWorkItem,
    editProject,
    editWorkItem,
    moveWorkItem,
    resetWorkItem,
    refresh,
    projects,
    persistenceError,
    isLoaded,
    workItems
  }
}

function ConversationWorkspace({
  onSelectionChange,
  onOpenWorkItem,
  projects,
  selection
}: {
  onSelectionChange: (selection: ConversationSelection) => void
  onOpenWorkItem: (workItemId: string) => void
  projects: Project[]
  selection: ConversationSelection
}): React.JSX.Element {
  return (
    <ConversationView
      conversationId={selection.conversationId}
      onConversationChange={onSelectionChange}
      onOpenWorkItem={onOpenWorkItem}
      project={projects.find(({ id }) => id === selection.projectId)}
    />
  )
}

function ProjectWorkspace({
  onEditProject,
  onOpenWorkItem,
  project,
  state
}: {
  onEditProject: () => void
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
  project: Project
  state: AppState
}): React.JSX.Element {
  return (
    <KanbanView
      onCreateWorkItem={state.createWorkItem}
      projects={state.projects}
      onEditProject={onEditProject}
      onMoveWorkItem={state.moveWorkItem}
      onOpenWorkItem={onOpenWorkItem}
      project={project}
      workItems={state.workItems.filter((workItem) => workItem.projectId === project.id)}
    />
  )
}

function WorkItemWorkspace({
  onBack,
  onOpenConversation,
  onOpenIdea,
  ideaName,
  planningConversationId,
  implementationConversationId,
  reviewConversationId,
  state,
  workItem
}: {
  onBack: (permanent?: boolean) => void
  onOpenConversation: (conversationId: string) => void
  onOpenIdea: (ideaId: string) => void
  ideaName?: string
  planningConversationId: string | null
  implementationConversationId: string | null
  reviewConversationId: string | null
  state: AppState
  workItem: WorkItem
}): React.JSX.Element {
  return (
    <WorkItemView
      key={workItem.id}
      onOpenIdea={onOpenIdea}
      ideaName={ideaName}
      projectName={state.projects.find(({ id }) => id === workItem.projectId)?.name ?? 'Project'}
      onClose={onBack}
      onDelete={() => {
        void state.deleteWorkItem(workItem)
      }}
      onEdit={(name, description, assistanceMode) =>
        state.editWorkItem(workItem, name, description, assistanceMode)
      }
      onOpenConversation={onOpenConversation}
      planningConversationId={planningConversationId}
      implementationConversationId={implementationConversationId}
      reviewConversationId={reviewConversationId}
      workItem={workItem}
    />
  )
}

type ConversationControlRequest = Parameters<typeof window.api.conversations.request>[0]
type ConversationControlReply = Awaited<ReturnType<typeof window.api.conversations.request>>

/** Sends a conversation control request, alerting the user on failure. */
async function requestConversationControl(
  request: ConversationControlRequest
): Promise<ConversationControlReply | null> {
  try {
    const reply = await window.api.conversations.request(request)
    if (!reply.ok) window.alert(reply.error)
    return reply
  } catch {
    window.alert('Conversation controls are unavailable.')
    return null
  }
}

function useWorkspaceConversations(state: AppState): {
  conversations: Conversation[]
  loaded: boolean
  remember: (conversation: Conversation) => void
  rename: (conversation: Conversation, title: string) => Promise<void>
  remove: (conversation: Conversation) => Promise<void>
} {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const revision = useRef(0)
  const remember = useCallback((conversation: Conversation): void => {
    revision.current++
    setConversations((current) => [
      conversation,
      ...current.filter(({ id }) => id !== conversation.id)
    ])
  }, [])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (!state.isLoaded) return
    let active = true
    const requestedRevision = revision.current
    void Promise.all(
      state.projects.map(({ id: projectId }) =>
        window.api.conversations.request({ action: 'list', projectId })
      )
    )
      .then((replies) => {
        if (!active || replies.some((reply) => !reply.ok)) return
        const listed = replies.flatMap((reply) => (reply.ok ? (reply.conversations ?? []) : []))
        setConversations((current) =>
          requestedRevision === revision.current
            ? listed
            : [
                ...current,
                ...listed.filter(
                  ({ id }) => !current.some((conversation) => conversation.id === id)
                )
              ]
        )
        setLoaded(true)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [state.isLoaded, state.projects])
  useEffect(
    () => window.api.conversations.onEvent(({ conversation }) => remember(conversation)),
    [remember]
  )
  const rename = async (conversation: Conversation, title: string): Promise<void> => {
    if (!title || title === conversation.title) return
    const reply = await requestConversationControl({
      action: 'rename',
      conversationId: conversation.id,
      title
    })
    const renamed = reply?.ok ? reply.conversation : undefined
    if (renamed)
      setConversations((current) => [
        renamed,
        ...current.filter(({ id }) => id !== conversation.id)
      ])
  }
  const remove = async (conversation: Conversation): Promise<void> => {
    if (!window.confirm(`Delete ${conversation.title}?`)) return
    const reply = await requestConversationControl({
      action: 'delete',
      conversationId: conversation.id
    })
    if (reply?.ok) setConversations((current) => current.filter(({ id }) => id !== conversation.id))
  }
  return { conversations, loaded, remember, rename, remove }
}

function tabTitle(tab: WorkspaceTab, state: AppState, conversations: Conversation[]): string {
  const content = tab.content
  switch (content.kind) {
    case 'ideas':
      return 'Ideas'
    case 'idea':
      return 'Idea'
    case 'supporting':
      return 'Supporting panel'
    case 'inbox':
      return 'Inbox'
    case 'projectEditor':
      return `Edit ${state.projects.find(({ id }) => id === content.entityId)?.name ?? 'Project'}`
    case 'project':
      return state.projects.find(({ id }) => id === content.entityId)?.name ?? 'Project'
    case 'workItem':
      return state.workItems.find(({ id }) => id === content.entityId)?.name ?? 'Work Item'
    case 'conversation':
      return content.entityId
        ? (conversations.find(({ id }) => id === content.entityId)?.title ?? 'Conversation')
        : `New conversation ? ${state.projects.find(({ id }) => id === content.projectId)?.name ?? 'Project'}`
  }
}

function WorkspaceTabContent({
  tab,
  tabs,
  state,
  conversations,
  ideas,
  registerIdeaSections,
  inner
}: {
  registerIdeaSections: (tabId: string, sections: SupportingPanelSection[] | null) => void
  inner: boolean
  ideas: IdeaState
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  state: AppState
  conversations: Conversation[]
}): React.JSX.Element | null {
  const viewId = inner ? `${tab.id}:inner` : tab.id
  const onIdeaSections = useCallback(
    (sections: SupportingPanelSection[] | null) => registerIdeaSections(viewId, sections),
    [registerIdeaSections, viewId]
  )
  const { adoptConversation } = tabs
  const content = tab.content
  const onSelectionChange = useCallback(
    (selection: ConversationSelection): void => {
      if (selection.conversationId)
        adoptConversation(tab.id, selection.conversationId, selection.projectId)
    },
    [tab.id, adoptConversation]
  )
  const openWorkItem = (item: WorkItem, permanent = false): void =>
    tabs.open({ kind: 'workItem', entityId: item.id }, permanent, tab.id)
  switch (content.kind) {
    case 'ideas':
      return (
        <IdeasView
          state={ideas}
          projects={state.projects}
          onOpen={(id) => tabs.open({ kind: 'idea', entityId: id }, true, tab.id)}
        />
      )
    case 'idea': {
      const idea = ideas.ideas.find((idea) => idea.id === content.entityId)
      return idea ? (
        <IdeaView
          onCreateProject={state.createProject}
          workItems={state.workItems}
          onOpenWorkItem={(id) => tabs.open({ kind: 'workItem', entityId: id }, true, tab.id)}
          onSections={onIdeaSections}
          idea={idea}
          state={ideas}
          projects={state.projects}
          conversations={conversations}
        />
      ) : null
    }
    case 'supporting':
      return null
    case 'inbox':
      return (
        <main className="mx-auto max-w-4xl">
          <Stack>
            <Title order={1}>Inbox</Title>
            <Text>Items requiring attention will appear here.</Text>
          </Stack>
        </main>
      )
    case 'conversation':
      return (
        <ConversationWorkspace
          onSelectionChange={onSelectionChange}
          onOpenWorkItem={(id) => {
            const item = state.workItems.find((item) => item.id === id)
            if (item) openWorkItem(item)
          }}
          projects={state.projects}
          selection={{ conversationId: content.entityId, projectId: content.projectId }}
        />
      )
    case 'project': {
      const project = state.projects.find(({ id }) => id === content.entityId)
      return project ? (
        <ProjectWorkspace
          onEditProject={() =>
            tabs.open({ kind: 'projectEditor', entityId: project.id }, false, tab.id)
          }
          onOpenWorkItem={openWorkItem}
          project={project}
          state={state}
        />
      ) : null
    }
    case 'projectEditor': {
      const project = state.projects.find(({ id }) => id === content.entityId)
      return project ? (
        <ProjectEditorView
          project={project}
          onBack={(permanent = false) =>
            tabs.open({ kind: 'project', entityId: project.id }, permanent, tab.id)
          }
          onDelete={() => state.deleteProject(project)}
          onEdit={(name, description, color, checks, commitInstructions, standardsFiles) =>
            state.editProject(
              project,
              name,
              description,
              color,
              checks,
              commitInstructions,
              standardsFiles
            )
          }
        />
      ) : null
    }
    case 'workItem': {
      const item = state.workItems.find(({ id }) => id === content.entityId)
      return item ? (
        <WorkItemWorkspace
          ideaName={ideas.ideas.find((idea) => idea.id === item.sourceSpecification?.ideaId)?.title}
          onOpenIdea={(id) => tabs.open({ kind: 'idea', entityId: id }, true, tab.id)}
          reviewConversationId={
            conversations.find(
              ({ workItemId, purpose }) => workItemId === item.id && purpose === 'review'
            )?.id ?? null
          }
          implementationConversationId={
            conversations.find(
              ({ workItemId, purpose }) => workItemId === item.id && purpose === 'implementation'
            )?.id ?? null
          }
          planningConversationId={
            conversations.find(
              ({ workItemId, purpose }) =>
                workItemId === item.id && purpose !== 'implementation' && purpose !== 'review'
            )?.id ?? null
          }
          onBack={(permanent = false) =>
            tabs.open({ kind: 'project', entityId: item.projectId }, permanent, tab.id)
          }
          onOpenConversation={(id) =>
            tabs.open(
              { kind: 'conversation', entityId: id, projectId: item.projectId },
              false,
              tab.id
            )
          }
          state={state}
          workItem={item}
        />
      ) : null
    }
  }
}

function WorkspaceNavigation({
  state,
  ideas,
  tabs,
  conversations,
  newProjectOpen,
  onNewProject
}: {
  state: AppState
  ideas: IdeaState
  tabs: WorkspaceTabs
  conversations: ReturnType<typeof useWorkspaceConversations>
  newProjectOpen: boolean
  onNewProject: () => void
}): React.JSX.Element {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const renaming = conversations.conversations.find(({ id }) => id === renamingId)
  const content = tabs.session.tabs.find(({ id }) => id === activeTabId(tabs.session))?.content
  const projectId =
    content?.kind === 'project' || content?.kind === 'projectEditor'
      ? content.entityId
      : content?.kind === 'conversation'
        ? content.projectId
        : content?.kind === 'workItem'
          ? state.workItems.find(({ id }) => id === content.entityId)?.projectId
          : null
  return (
    <>
      <Sidebar
        ideas={ideas.ideas}
        ideaConversations={conversations.conversations.filter(
          (conversation) => conversation.projectId === null
        )}
        currentIdeaId={content?.kind === 'idea' ? content.entityId : null}
        ideasSelected={content?.kind === 'ideas'}
        onOpenIdea={(idea, permanent) => tabs.open({ kind: 'idea', entityId: idea.id }, permanent)}
        onOpenIdeas={() => tabs.open({ kind: 'ideas', entityId: 'all' }, true)}
        conversations={conversations.conversations.filter(
          (conversation) => conversation.projectId !== null
        )}
        currentConversationId={content?.kind === 'conversation' ? content.entityId : null}
        currentProjectId={projectId ?? null}
        currentWorkItemId={content?.kind === 'workItem' ? content.entityId : null}
        inboxSelected={content?.kind === 'inbox'}
        newProjectSelected={newProjectOpen}
        onDeleteConversation={(conversation) => void conversations.remove(conversation)}
        onNewProject={onNewProject}
        onOpenConversation={(conversation, permanent) =>
          tabs.open(
            { kind: 'conversation', entityId: conversation.id, projectId: conversation.projectId },
            permanent
          )
        }
        onOpenInbox={(permanent) => tabs.open({ kind: 'inbox' }, permanent)}
        onOpenProject={(project, permanent) =>
          tabs.open({ kind: 'project', entityId: project.id }, permanent)
        }
        onOpenWorkItem={(item, permanent) =>
          tabs.open({ kind: 'workItem', entityId: item.id }, permanent)
        }
        onRenameConversation={(conversation) => setRenamingId(conversation.id)}
        projects={state.projects}
        workItems={state.workItems}
      />
      {renaming && (
        <RenameConversationModal
          key={renaming.id}
          conversation={renaming}
          onClose={() => setRenamingId(null)}
          onRename={conversations.rename}
        />
      )}
    </>
  )
}

function Workspace(): React.JSX.Element {
  const state = useAppState()
  const ideas = useIdeas()
  const [ideaSections, setIdeaSections] = useState<Record<string, SupportingPanelSection[]>>({})
  const registerIdeaSections = useCallback(
    (tabId: string, sections: SupportingPanelSection[] | null): void => {
      setIdeaSections((current) => {
        const next = { ...current }
        if (sections) next[tabId] = sections
        else delete next[tabId]
        return next
      })
    },
    []
  )
  const tabs = useWorkspaceTabs()
  useWorkspaceMenuCommands(tabs)
  const { setSession } = tabs
  const conversations = useWorkspaceConversations(state)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const ready = state.isLoaded && ideas.loaded && tabs.loaded && conversations.loaded
  useEffect(() => {
    if (!ready) return
    setSession((current) => {
      const valid = current.tabs.filter(({ content }) => {
        if (content.kind === 'supporting') return false
        if (content.kind === 'inbox' || content.kind === 'ideas') return true
        if (content.kind === 'idea') return true
        if (content.kind === 'project' || content.kind === 'projectEditor')
          return state.projects.some(({ id }) => id === content.entityId)
        if (content.kind === 'workItem')
          return state.workItems.some(({ id }) => id === content.entityId)
        return (
          (content.projectId === null ||
            state.projects.some(({ id }) => id === content.projectId)) &&
          (!content.entityId ||
            conversations.conversations.some(({ id }) => id === content.entityId))
        )
      })
      if (valid.length === current.tabs.length) return current
      return pruneWorkspace({ ...current, tabs: valid })
    })
  }, [ready, state.projects, state.workItems, ideas.ideas, conversations.conversations, setSession])
  const active = tabs.session.tabs.find(({ id }) => id === activeTabId(tabs.session))
  const activeViewId =
    active?.innerView && tabs.session.innerFocusedId === active.id
      ? `${active.id}:inner`
      : active?.id
  const content = active?.content
  const activeConversation =
    content?.kind === 'conversation'
      ? conversations.conversations.find(({ id }) => id === content.entityId)
      : undefined
  const terminalWorkItem = state.workItems.find(
    ({ id }) =>
      id === (content?.kind === 'workItem' ? content.entityId : activeConversation?.workItemId)
  )
  const terminalProjectId =
    content?.kind === 'project' || content?.kind === 'projectEditor'
      ? content.entityId
      : content?.kind === 'conversation'
        ? content.projectId
        : terminalWorkItem?.projectId
  const terminalProject = state.projects.find(({ id }) => id === terminalProjectId)
  useWorkbenchCommands([
    { id: 'file.newProject', enabled: ready, run: () => setNewProjectOpen(true) },
    {
      id: 'file.newIdea',
      enabled: ready,
      run: () => tabs.open({ kind: 'ideas', entityId: 'all' }, true)
    },
    {
      id: 'file.newConversation',
      enabled: ready && !!terminalProject,
      run: () =>
        tabs.open(
          { kind: 'conversation', entityId: null, projectId: terminalProject?.id ?? null },
          true
        )
    },
    {
      id: 'file.newWorkItem',
      enabled: ready && !!terminalProject,
      run: () => {
        if (!terminalProject) return
        tabs.open({ kind: 'project', entityId: terminalProject.id }, true)
        setSession((current) => ({
          ...current,
          tabs: current.tabs.map((tab) =>
            tab.id === activeTabId(current)
              ? { ...tab, values: { ...tab.values, 'creating-work-item': true } }
              : tab
          )
        }))
      }
    },
    {
      id: 'go.ideas',
      enabled: ready,
      run: () => tabs.open({ kind: 'ideas', entityId: 'all' }, true)
    },
    { id: 'go.inbox', enabled: ready, run: () => tabs.open({ kind: 'inbox' }, true) },
    {
      id: 'go.project',
      enabled: !!terminalProject,
      run: () => {
        if (terminalProject) tabs.open({ kind: 'project', entityId: terminalProject.id }, true)
      }
    }
  ])
  const terminalScope = terminalProject?.repositoryLocation
    ? { projectId: terminalProject.id, workItemId: terminalWorkItem?.id ?? null }
    : undefined
  const title = (tab: WorkspaceTab): string =>
    tab.content.kind === 'idea'
      ? (ideas.ideas.find(
          (idea) => idea.id === ('entityId' in tab.content ? tab.content.entityId : '')
        )?.title ?? 'Idea')
      : tabTitle(tab, state, conversations.conversations)
  return (
    <>
      <ConversationNavigationContext.Provider
        value={(conversation) => {
          flushSync(() => conversations.remember(conversation))
          tabs.open(
            { kind: 'conversation', entityId: conversation.id, projectId: conversation.projectId },
            true,
            activeTabId(tabs.getSession()) ?? undefined
          )
        }}
      >
        <WorkbenchLayout
          context={active ? title(active) : 'Workspace'}
          terminalScope={terminalScope}
          supportingContextKey={activeViewId ?? 'empty'}
          supportingSections={
            content?.kind === 'idea' && active
              ? (ideaSections[activeViewId!] ?? [])
              : workspaceSupportingSections({
                  tab: active,
                  projects: state.projects,
                  workItems: state.workItems,
                  conversations: conversations.conversations,
                  runs: state.agentRuns,
                  onOpenWorkItem: (item) => tabs.open({ kind: 'workItem', entityId: item.id }, true)
                })
          }
          hasContent={ready && !!tabs.session.tabs.length}
          navigation={
            <WorkspaceNavigation
              ideas={ideas}
              state={state}
              tabs={tabs}
              conversations={conversations}
              newProjectOpen={newProjectOpen}
              onNewProject={() => setNewProjectOpen(true)}
            />
          }
        >
          {ready && (
            <WorkspaceEditors tabs={tabs} title={title}>
              {(tab, inner) => (
                <WorkspaceTabContent
                  inner={inner}
                  registerIdeaSections={registerIdeaSections}
                  ideas={ideas}
                  tab={tab}
                  tabs={tabs}
                  state={state}
                  conversations={conversations.conversations}
                />
              )}
            </WorkspaceEditors>
          )}
        </WorkbenchLayout>
      </ConversationNavigationContext.Provider>
      {(state.persistenceError || tabs.error) && (
        <div
          className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 rounded-sm bg-background-secondary p-3 text-foreground"
          role="alert"
        >
          {state.persistenceError ?? tabs.error}
        </div>
      )}
      <NewProjectModal
        onClose={() => setNewProjectOpen(false)}
        onCreateProject={state.createProject}
        opened={newProjectOpen}
      />
      <UnsavedTabModal tabs={tabs} />
      <ClickUpNotices />
      <TaskSourceContext.Provider value="github">
        <ClickUpNotices />
      </TaskSourceContext.Provider>
      <DiagnosticContext workItemId={terminalWorkItem?.id} />
      <ModelRecommendationPrompt />
    </>
  )
}

export default function App(): React.JSX.Element {
  return <Workspace />
}
