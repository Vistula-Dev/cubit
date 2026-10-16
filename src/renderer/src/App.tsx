import { Project } from './models/Project'
import { type KanbanColumnId, type KanbanItemOrder } from './models/kanban'
import { WorkItem } from './models/WorkItem'
import { recordExecutionProposalRun, recordImplementationPlanRun } from './models/agentRuns'
import KanbanView from './views/KanbanView'
import ProjectEditorView from './views/ProjectEditorView'
import WorkItemView from './views/WorkItemView'
import WorkbenchLayout from './components/WorkbenchLayout'
import Sidebar from './components/Sidebar'
import type { AgentRunSnapshot } from '../../shared/agentRuns'
import type { Conversation, ConversationModelTarget } from '../../shared/conversations'
import { useCallback, useEffect, useRef, useState } from 'react'
import ConversationView, { type ConversationSelection } from './views/ConversationView'
import type { CreateWorkItemRequest, ProjectReply, ProjectRequest } from '../../shared/projects'
import { getLatestImplementationPlanTarget } from '../../shared/workItemTimeline'
import type { ProjectCheck } from '../../shared/checks'
import { NewProjectModal } from './views/ProjectsView'
import { Stack, Text, Title } from '@mantine/core'
import { useWorkspaceTabs, type WorkspaceTabs } from './components/useWorkspaceTabs'
import { UnsavedTabModal } from './components/WorkspaceTabs'
import WorkspaceEditors from './components/WorkspaceEditors'
import { workspaceSupportingSections } from './components/workspaceSupportingSections'
import { activeTabId, pruneWorkspace, type WorkspaceTab } from './models/workspaceTabs'

interface AppState {
  agentRuns: AgentRunSnapshot[]
  cancelAgentRun: (runId: string) => void
  createProject: (request: ProjectRequest) => Promise<string | null>
  createWorkItem: (request: CreateWorkItemRequest) => Promise<string | null>
  deleteProject: (project: Project) => Promise<void>
  deleteWorkItem: (workItem: WorkItem) => Promise<void>
  decideImplementationPlan: (
    workItem: WorkItem,
    decision: 'accept' | 'reject',
    comment?: string
  ) => Promise<string | null>
  editProject: (
    project: Project,
    name: string,
    description: string,
    color: string,
    checks: ProjectCheck[]
  ) => Promise<string | null>
  editWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => Promise<string | null>
  generateExecutionProposal: (
    workItem: WorkItem,
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  generateImplementationPlan: (
    workItem: WorkItem,
    target: ConversationModelTarget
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
        snapshot.kind === 'execution_proposal'
          ? recordExecutionProposalRun(workItem, snapshot)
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
      ({ id, name, description, color, repositoryLocation, checks }) =>
        new Project(name, description, color, repositoryLocation, id, checks)
    )
    const nextWorkItems = reply.workItems.map(
      ({
        id,
        projectId,
        name,
        description,
        assistanceMode,
        ordering,
        timeline,
        promotion,
        workspace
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
          workspace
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

  const createProject = async (request: ProjectRequest): Promise<string | null> => {
    const reply = await sendRequest(request)
    return reply?.ok ? null : reply && !reply.ok ? reply.error : 'Project controls are unavailable.'
  }

  const editProject = (
    project: Project,
    name: string,
    description: string,
    color: string,
    checks: ProjectCheck[]
  ): Promise<string | null> =>
    sendRequest({ action: 'edit', projectId: project.id, name, description, color, checks }).then(
      (reply) =>
        reply?.ok ? null : reply && !reply.ok ? reply.error : 'Project controls are unavailable.'
    )

  const deleteProject = async (project: Project): Promise<void> => {
    await Promise.all(
      workItems
        .filter(({ projectId }) => projectId === project.id)
        .map(({ id: workItemId }) =>
          window.api.agentRuns.request({ action: 'discard', workItemId })
        )
    )
    await sendCommand({ action: 'delete', projectId: project.id })
  }

  const deleteWorkItem = async (workItem: WorkItem): Promise<void> => {
    await window.api.agentRuns.request({ action: 'discard', workItemId: workItem.id })
    await sendCommand({ action: 'deleteWorkItem', workItemId: workItem.id })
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
    const lifecycleState =
      columnId === 'attention'
        ? undefined
        : (
            {
              backlog: 'draft',
              planning: 'planning',
              running: 'implementing',
              review: 'review',
              done: 'completed'
            } as const
          )[columnId]
    const workItem = workItems.find(({ id }) => id === workItemId)
    if (!workItem || !lifecycleState || workItem.assistanceMode) return Promise.resolve()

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

  const generateExecutionProposal = async (
    workItem: WorkItem,
    provider: 'ollama' | 'lmstudio',
    model: string
  ): Promise<string | null> => {
    const project = projectsRef.current.find(({ id }) => id === workItem.projectId)
    if (!workItem.assistanceMode || !project?.repositoryLocation)
      return 'This assisted Work Item needs a project repository.'
    const runId = crypto.randomUUID()
    receiveAgentRun({
      kind: 'execution_proposal',
      runId,
      workItemId: workItem.id,
      status: 'running'
    })
    try {
      const reply = await window.api.agentRuns.request({
        action: 'startExecutionProposal',
        runId,
        workItemId: workItem.id,
        provider,
        model
      })
      reply.runs.forEach((snapshot) => receiveAgentRun(snapshot))
      if (reply.accepted) return null
      const message = reply.error ?? 'Execution proposal generation could not start.'
      receiveAgentRun({
        kind: 'execution_proposal',
        runId,
        workItemId: workItem.id,
        status: 'failed',
        message
      })
      return message
    } catch {
      const message = 'Agent Run controls are unavailable. Open this application in Electron.'
      receiveAgentRun({
        kind: 'execution_proposal',
        runId,
        workItemId: workItem.id,
        status: 'failed',
        message
      })
      return message
    }
  }

  const generateImplementationPlan = async (
    workItem: WorkItem,
    target: ConversationModelTarget
  ): Promise<string | null> => {
    const project = projectsRef.current.find(({ id }) => id === workItem.projectId)
    if (!workItem.assistanceMode || !project?.repositoryLocation)
      return 'This assisted Work Item needs a project repository.'
    const runId = crypto.randomUUID()
    receiveAgentRun(
      {
        kind: 'implementation_plan',
        runId,
        workItemId: workItem.id,
        status: 'running'
      },
      target
    )
    try {
      const reply = await window.api.agentRuns.request({
        action: 'startImplementationPlan',
        runId,
        workItemId: workItem.id,
        target
      })
      reply.runs.forEach((snapshot) => receiveAgentRun(snapshot))
      if (reply.accepted) return null
      const message = reply.error ?? 'Implementation plan generation could not start.'
      receiveAgentRun({
        kind: 'implementation_plan',
        runId,
        workItemId: workItem.id,
        status: 'failed',
        message
      })
      return message
    } catch {
      const message = 'Agent Run controls are unavailable. Open this application in Electron.'
      receiveAgentRun({
        kind: 'implementation_plan',
        runId,
        workItemId: workItem.id,
        status: 'failed',
        message
      })
      return message
    }
  }

  const decideImplementationPlan = async (
    workItem: WorkItem,
    decision: 'accept' | 'reject',
    comment?: string
  ): Promise<string | null> => {
    if (decision === 'accept') {
      const reply = await sendRequest({
        action: 'acceptImplementationPlan',
        workItemId: workItem.id
      })
      return reply?.ok ? null : (reply?.error ?? 'Gate 1 decision controls are unavailable.')
    }
    try {
      const { runs } = await window.api.agentRuns.request({ action: 'status' })
      if (runs.some(({ status }) => status === 'running'))
        return 'Another Agent Run is active. Wait for it to finish before rejecting this plan.'
    } catch {
      return 'Agent Run controls are unavailable. Open this application in Electron.'
    }

    const target = getLatestImplementationPlanTarget(workItem.timeline)
    let targetAvailable = false
    if (target)
      try {
        const { statuses } = await window.api.providers.request({ action: 'status' })
        const model = statuses
          .find(({ id, available }) => id === target.providerId && available)
          ?.models.find(({ id }) => id === target.modelId)
        targetAvailable = Boolean(
          model && (!target.effort || model.efforts?.includes(target.effort))
        )
      } catch {
        targetAvailable = false
      }

    const reply = await sendRequest({
      action: 'rejectImplementationPlan',
      workItemId: workItem.id,
      comment: comment ?? ''
    })
    if (!reply?.ok) return reply?.error ?? 'Gate 1 decision controls are unavailable.'
    if (!target)
      return 'Plan rejected, but its model configuration was not recorded. Select an available model on the Implementation Plan tab.'
    if (!targetAvailable)
      return 'Plan rejected, but the previous model configuration is no longer available. Select an available model on the Implementation Plan tab.'

    const currentWorkItem = workItemsRef.current.find(({ id }) => id === workItem.id) ?? workItem
    return generateImplementationPlan(currentWorkItem, target)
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
    decideImplementationPlan,
    editProject,
    editWorkItem,
    generateExecutionProposal,
    generateImplementationPlan,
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
  state,
  workItem
}: {
  onBack: (permanent?: boolean) => void
  onOpenConversation: (conversationId: string) => void
  state: AppState
  workItem: WorkItem
}): React.JSX.Element {
  return (
    <WorkItemView
      key={workItem.id}
      projectName={state.projects.find(({ id }) => id === workItem.projectId)?.name ?? 'Project'}
      onClose={onBack}
      onDelete={() => {
        void state.deleteWorkItem(workItem)
      }}
      onEdit={(name, description, assistanceMode) =>
        state.editWorkItem(workItem, name, description, assistanceMode)
      }
      onOpenConversation={onOpenConversation}
      workItem={workItem}
    />
  )
}

function useWorkspaceConversations(state: AppState): {
  conversations: Conversation[]
  loaded: boolean
  rename: (conversation: Conversation) => Promise<void>
  remove: (conversation: Conversation) => Promise<void>
} {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (!state.isLoaded) return
    let active = true
    void Promise.all(
      state.projects.map(({ id: projectId }) =>
        window.api.conversations.request({ action: 'list', projectId })
      )
    )
      .then((replies) => {
        if (!active || replies.some((reply) => !reply.ok)) return
        setConversations(replies.flatMap((reply) => (reply.ok ? (reply.conversations ?? []) : [])))
        setLoaded(true)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [state.isLoaded, state.projects])
  useEffect(
    () =>
      window.api.conversations.onEvent(({ conversation }) => {
        setConversations((current) => [
          conversation,
          ...current.filter(({ id }) => id !== conversation.id)
        ])
      }),
    []
  )
  const rename = async (conversation: Conversation): Promise<void> => {
    const title = window.prompt('Rename Conversation', conversation.title)?.trim()
    if (!title || title === conversation.title) return
    try {
      const reply = await window.api.conversations.request({
        action: 'rename',
        conversationId: conversation.id,
        title
      })
      if (reply.ok && reply.conversation)
        setConversations((current) => [
          reply.conversation!,
          ...current.filter(({ id }) => id !== conversation.id)
        ])
      else if (!reply.ok) window.alert(reply.error)
    } catch {
      window.alert('Conversation controls are unavailable.')
    }
  }
  const remove = async (conversation: Conversation): Promise<void> => {
    if (!window.confirm(`Delete ${conversation.title}?`)) return
    try {
      const reply = await window.api.conversations.request({
        action: 'delete',
        conversationId: conversation.id
      })
      if (!reply.ok) {
        window.alert(reply.error)
        return
      }
      setConversations((current) => current.filter(({ id }) => id !== conversation.id))
    } catch {
      window.alert('Conversation controls are unavailable.')
    }
  }
  return { conversations, loaded, rename, remove }
}

function tabTitle(tab: WorkspaceTab, state: AppState, conversations: Conversation[]): string {
  const content = tab.content
  switch (content.kind) {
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
  state
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  state: AppState
}): React.JSX.Element | null {
  const { adoptConversation } = tabs
  const content = tab.content
  const onSelectionChange = useCallback(
    (selection: ConversationSelection): void => {
      if (selection.conversationId && selection.projectId)
        adoptConversation(tab.id, selection.conversationId, selection.projectId)
    },
    [tab.id, adoptConversation]
  )
  const openWorkItem = (item: WorkItem, permanent = false): void =>
    tabs.open({ kind: 'workItem', entityId: item.id }, permanent, tab.id)
  switch (content.kind) {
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
          onEdit={(name, description, color, checks) =>
            state.editProject(project, name, description, color, checks)
          }
        />
      ) : null
    }
    case 'workItem': {
      const item = state.workItems.find(({ id }) => id === content.entityId)
      return item ? (
        <WorkItemWorkspace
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
  tabs,
  conversations,
  newProjectOpen,
  onNewProject
}: {
  state: AppState
  tabs: WorkspaceTabs
  conversations: ReturnType<typeof useWorkspaceConversations>
  newProjectOpen: boolean
  onNewProject: () => void
}): React.JSX.Element {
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
    <Sidebar
      conversations={conversations.conversations}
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
      onRenameConversation={(conversation) => void conversations.rename(conversation)}
      projects={state.projects}
      workItems={state.workItems}
    />
  )
}

function Workspace(): React.JSX.Element {
  const state = useAppState()
  const tabs = useWorkspaceTabs()
  const { setSession } = tabs
  const conversations = useWorkspaceConversations(state)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const ready = state.isLoaded && tabs.loaded && conversations.loaded
  useEffect(() => {
    if (!ready) return
    setSession((current) => {
      const valid = current.tabs.filter(({ content }) => {
        if (content.kind === 'supporting') return false
        if (content.kind === 'inbox') return true
        if (content.kind === 'project' || content.kind === 'projectEditor')
          return state.projects.some(({ id }) => id === content.entityId)
        if (content.kind === 'workItem')
          return state.workItems.some(({ id }) => id === content.entityId)
        return (
          state.projects.some(({ id }) => id === content.projectId) &&
          (!content.entityId ||
            conversations.conversations.some(({ id }) => id === content.entityId))
        )
      })
      if (valid.length === current.tabs.length) return current
      return pruneWorkspace({ ...current, tabs: valid })
    })
  }, [ready, state.projects, state.workItems, conversations.conversations, setSession])
  const active = tabs.session.tabs.find(({ id }) => id === activeTabId(tabs.session))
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
  const terminalScope = terminalProject?.repositoryLocation
    ? { projectId: terminalProject.id, workItemId: terminalWorkItem?.id ?? null }
    : undefined
  const title = (tab: WorkspaceTab): string => tabTitle(tab, state, conversations.conversations)
  return (
    <>
      <WorkbenchLayout
        context={active ? title(active) : 'Workspace'}
        terminalScope={terminalScope}
        supportingContextKey={active?.id ?? 'empty'}
        supportingSections={workspaceSupportingSections({
          tab: active,
          projects: state.projects,
          workItems: state.workItems,
          conversations: conversations.conversations,
          runs: state.agentRuns,
          onOpenWorkItem: (item) => tabs.open({ kind: 'workItem', entityId: item.id }, true)
        })}
        hasContent={ready && !!tabs.session.tabs.length}
        navigation={
          <WorkspaceNavigation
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
            {(tab) => <WorkspaceTabContent tab={tab} tabs={tabs} state={state} />}
          </WorkspaceEditors>
        )}
      </WorkbenchLayout>
      {(state.persistenceError || tabs.error) && (
        <div
          className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-sm bg-background-secondary p-3 text-foreground"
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
    </>
  )
}

export default function App(): React.JSX.Element {
  return <Workspace />
}
