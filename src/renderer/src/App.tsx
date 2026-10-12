import { Project } from './models/Project'
import { type KanbanColumnId, type KanbanItemOrder } from './models/kanban'
import { WorkItem } from './models/WorkItem'
import { recordExecutionProposalRun, recordImplementationPlanRun } from './models/agentRuns'
import KanbanView from './views/KanbanView'
import WorkItemView from './views/WorkItemView'
import ProjectsView from './views/ProjectsView'
import WorkbenchLayout from './components/WorkbenchLayout'
import Sidebar from './components/Sidebar'
import { KanbanOverview, KanbanAttention } from './components/KanbanSupport'
import { conversationToolSections } from './components/conversationToolSections'
import {
  ConversationChanges,
  ConversationFiles,
  ConversationTaskContext
} from './components/ConversationSupport'
import type { AgentRunSnapshot } from '../../shared/agentRuns'
import type { Conversation, ConversationModelTarget } from '../../shared/conversations'
import { useCallback, useEffect, useRef, useState } from 'react'
import ConversationView, { type ConversationSelection } from './views/ConversationView'
import type { ProjectReply, ProjectRequest } from '../../shared/projects'
import { getLatestImplementationPlanTarget } from '../../shared/workItemTimeline'
import type { ProjectCheck } from '../../shared/checks'
import { NewProjectModal } from './views/ProjectsView'
import { Stack, Text, Title } from '@mantine/core'

interface AppState {
  agentRuns: AgentRunSnapshot[]
  cancelAgentRun: (runId: string) => void
  createProject: (request: ProjectRequest) => Promise<string | null>
  createWorkItem: (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => Promise<void>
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
  ) => Promise<void>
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
  selectedProject: Project | null
  setSelectedProject: React.Dispatch<React.SetStateAction<Project | null>>
  isLoaded: boolean
  workItems: WorkItem[]
}

function useAppState(): AppState {
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProject, setSelectedProject] = useState<Project | null>(null)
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
    setSelectedProject((current) =>
      current ? (nextProjects.find(({ id }) => id === current.id) ?? null) : null
    )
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
  ): Promise<void> =>
    sendCommand({ action: 'edit', projectId: project.id, name, description, color, checks })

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

  const createWorkItem = (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ): Promise<void> =>
    sendCommand({
      action: 'createWorkItem',
      projectId: project.id,
      name,
      description,
      assistanceMode
    })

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
    selectedProject,
    setSelectedProject,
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
  onOpenConversation,
  onOpenWorkItem,
  project,
  state
}: {
  onOpenConversation: (conversationId?: string) => void
  onOpenWorkItem: (workItem: WorkItem) => void
  project: Project
  state: AppState
}): React.JSX.Element {
  return (
    <KanbanView
      agentRuns={state.agentRuns}
      onCancelAgentRun={state.cancelAgentRun}
      onCreateWorkItem={(name, description, assistanceMode) =>
        state.createWorkItem(project, name, description, assistanceMode)
      }
      onDeleteProject={() => state.deleteProject(project)}
      onDecideImplementationPlan={state.decideImplementationPlan}
      onEditProject={(name, description, color, checks) =>
        state.editProject(project, name, description, color, checks)
      }
      onGenerateExecutionProposal={state.generateExecutionProposal}
      onGenerateImplementationPlan={state.generateImplementationPlan}
      onMoveWorkItem={state.moveWorkItem}
      onOpenConversation={onOpenConversation}
      onOpenWorkItem={onOpenWorkItem}
      onResetWorkItem={state.resetWorkItem}
      onReturnToProjects={() => state.setSelectedProject(null)}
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
  onBack: () => void
  onOpenConversation: (conversationId: string) => void
  state: AppState
  workItem: WorkItem
}): React.JSX.Element {
  const run = state.agentRuns.find(({ workItemId }) => workItemId === workItem.id)
  return (
    <WorkItemView
      activeRun={run?.kind === 'execution_proposal' ? run : null}
      anotherRunActive={state.agentRuns.some(
        ({ status, workItemId }) => status === 'running' && workItemId !== workItem.id
      )}
      key={workItem.id}
      onCancelAgentRun={state.cancelAgentRun}
      onClose={onBack}
      onDelete={() => {
        void state.deleteWorkItem(workItem)
        onBack()
      }}
      onEdit={(name, description, assistanceMode) =>
        state.editWorkItem(workItem, name, description, assistanceMode)
      }
      onGenerateExecutionProposal={(provider, model) =>
        state.generateExecutionProposal(workItem, provider, model)
      }
      onOpenConversation={onOpenConversation}
      workItem={workItem}
    />
  )
}

function Workspace(): React.JSX.Element {
  const state = useAppState()
  const project = state.selectedProject
  const [conversationSource, setConversationSource] = useState<'chat' | 'project' | null>(null)
  const [conversationSelection, setConversationSelection] = useState<ConversationSelection>({
    conversationId: null,
    projectId: null
  })
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [openWorkItemId, setOpenWorkItemId] = useState<string | null>(null)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const [inboxOpen, setInboxOpen] = useState(false)
  const removeConversation = useCallback((conversationId: string) => {
    setConversations((current) => current.filter(({ id }) => id !== conversationId))
  }, [])
  const renameConversation = async (conversation: Conversation): Promise<void> => {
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
  const deleteConversation = async (conversation: Conversation): Promise<void> => {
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
      removeConversation(conversation.id)
      setConversationSelection((current) =>
        current.conversationId === conversation.id
          ? { conversationId: null, projectId: conversation.projectId }
          : current
      )
    } catch {
      window.alert('Conversation controls are unavailable.')
    }
  }

  useEffect(() => {
    if (!state.isLoaded) return
    let active = true
    void Promise.all(
      state.projects.map(({ id: projectId }) =>
        window.api.conversations.request({ action: 'list', projectId })
      )
    )
      .then((replies) => {
        if (active)
          setConversations(
            replies.flatMap((reply) => (reply.ok ? (reply.conversations ?? []) : []))
          )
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

  const openWorkspace = (): void => {
    setConversationSource(null)
    setInboxOpen(false)
    setOpenWorkItemId(null)
  }
  const openConversations = (): void => {
    setInboxOpen(false)
    setConversationSelection({
      conversationId: null,
      projectId: project?.id ?? state.projects[0]?.id ?? null
    })
    setConversationSource('chat')
  }
  const openProjectConversation = (conversationId?: string): void => {
    if (!project) return
    if (conversationId || conversationSelection.projectId !== project.id)
      setConversationSelection({ conversationId: conversationId ?? null, projectId: project.id })
    setOpenWorkItemId(null)
    setConversationSource('project')
  }
  const openWorkItem = (item: WorkItem): void => {
    state.setSelectedProject(state.projects.find(({ id }) => id === item.projectId) ?? null)
    setOpenWorkItemId(item.id)
    setConversationSource(null)
    setInboxOpen(false)
  }
  const navigation = (
    <Sidebar
      conversations={conversations}
      currentConversationId={conversationSource ? conversationSelection.conversationId : null}
      currentProjectId={!conversationSource && !inboxOpen ? (project?.id ?? null) : null}
      currentWorkItemId={openWorkItemId}
      inboxSelected={inboxOpen}
      newProjectSelected={newProjectOpen}
      onDeleteConversation={(conversation) => void deleteConversation(conversation)}
      onNewProject={() => setNewProjectOpen(true)}
      onOpenConversation={(conversation) => {
        state.setSelectedProject(
          state.projects.find(({ id }) => id === conversation.projectId) ?? null
        )
        setConversationSelection({
          conversationId: conversation.id,
          projectId: conversation.projectId
        })
        setOpenWorkItemId(null)
        setInboxOpen(false)
        setConversationSource('chat')
      }}
      onOpenInbox={() => {
        setInboxOpen(true)
        setConversationSource(null)
        setOpenWorkItemId(null)
      }}
      onOpenProject={(nextProject) => {
        state.setSelectedProject(nextProject)
        setConversationSource(null)
        setInboxOpen(false)
        setOpenWorkItemId(null)
      }}
      onOpenWorkItem={openWorkItem}
      onRenameConversation={(conversation) => void renameConversation(conversation)}
      projects={state.projects}
      workItems={state.workItems}
    />
  )
  const activeConversation = conversations.find(
    ({ id }) => id === conversationSelection.conversationId
  )
  const activeWorkItem = state.workItems.find(({ id }) => id === activeConversation?.workItemId)
  const activeProject = state.projects.find(({ id }) => id === conversationSelection.projectId)
  const workspaceScope = activeProject
    ? { projectId: activeProject.id, workItemId: activeWorkItem?.id ?? null }
    : undefined
  const renderWorkbench = (content: React.ReactNode, context: string): React.JSX.Element => (
    <>
      <WorkbenchLayout
        context={context}
        navigation={navigation}
        onOpenWorkspace={openWorkspace}
        supportingContextKey={
          conversationSource
            ? `conversation:${conversationSelection.projectId}:${conversationSelection.conversationId ?? 'new'}`
            : `workspace:${project?.id ?? 'projects'}:${openWorkItemId ?? ''}:${inboxOpen}`
        }
        supportingSections={
          conversationSource
            ? [
                {
                  id: 'changes',
                  title: 'Changes',
                  content: (
                    <ConversationChanges
                      conversation={activeConversation}
                      scope={workspaceScope}
                      hasBase={!!activeWorkItem?.workspace}
                    />
                  )
                },
                {
                  id: 'files',
                  title: 'Files',
                  content: (
                    <ConversationFiles conversation={activeConversation} scope={workspaceScope} />
                  )
                },
                {
                  id: 'task',
                  title: 'Task context',
                  content: (
                    <ConversationTaskContext
                      conversation={activeConversation}
                      project={state.projects.find(
                        ({ id }) => id === conversationSelection.projectId
                      )}
                      workItem={state.workItems.find(
                        ({ id }) => id === activeConversation?.workItemId
                      )}
                      onOpenWorkItem={openWorkItem}
                    />
                  )
                },
                ...conversationToolSections({
                  scope: workspaceScope,
                  conversation: activeConversation,
                  workItem: activeWorkItem,
                  runs: state.agentRuns
                })
              ]
            : project && !openWorkItemId && !inboxOpen
              ? [
                  {
                    id: 'overview',
                    title: 'Overview',
                    content: (
                      <KanbanOverview
                        project={project}
                        workItems={state.workItems.filter((item) => item.projectId === project.id)}
                        conversations={conversations.filter(
                          (item) => item.projectId === project.id
                        )}
                        agentRuns={state.agentRuns}
                      />
                    )
                  },
                  {
                    id: 'attention',
                    title: 'Attention',
                    content: (
                      <KanbanAttention
                        workItems={state.workItems.filter((item) => item.projectId === project.id)}
                        conversations={conversations.filter(
                          (item) => item.projectId === project.id
                        )}
                        onOpenWorkItem={openWorkItem}
                      />
                    )
                  }
                ]
              : []
        }
      >
        {content}
      </WorkbenchLayout>
      <NewProjectModal
        onClose={() => setNewProjectOpen(false)}
        onCreateProject={state.createProject}
        opened={newProjectOpen}
      />
    </>
  )

  if (state.persistenceError)
    return renderWorkbench(<main role="alert">{state.persistenceError}</main>, 'Workspace')
  if (!state.isLoaded) return renderWorkbench(<main>Loading saved state…</main>, 'Workspace')

  if (inboxOpen)
    return renderWorkbench(
      <main className="mx-auto max-w-4xl">
        <Stack>
          <Title order={1}>Inbox</Title>
          <Text>Items requiring attention will appear here.</Text>
        </Stack>
      </main>,
      'Inbox'
    )

  if (conversationSource) {
    return renderWorkbench(
      <ConversationWorkspace
        onSelectionChange={setConversationSelection}
        onOpenWorkItem={(workItemId) => {
          const item = state.workItems.find(({ id }) => id === workItemId)
          if (item) openWorkItem(item)
        }}
        projects={state.projects}
        selection={conversationSelection}
      />,
      project?.name ?? 'Conversations'
    )
  }

  const workItem = state.workItems.find(
    ({ id, projectId }) => id === openWorkItemId && projectId === project?.id
  )
  if (project && workItem)
    return renderWorkbench(
      <WorkItemWorkspace
        onBack={() => setOpenWorkItemId(null)}
        onOpenConversation={openProjectConversation}
        state={state}
        workItem={workItem}
      />,
      workItem.name
    )

  if (project) {
    return renderWorkbench(
      <ProjectWorkspace
        onOpenConversation={openProjectConversation}
        onOpenWorkItem={(item) => setOpenWorkItemId(item.id)}
        project={project}
        state={state}
      />,
      project.name
    )
  }

  return renderWorkbench(
    <ProjectsView
      onCreateProject={state.createProject}
      onOpenChat={openConversations}
      onOpenProject={state.setSelectedProject}
      projects={state.projects}
    />,
    'All projects'
  )
}

export default function App(): React.JSX.Element {
  return <Workspace />
}
