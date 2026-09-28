import { Project } from './models/Project'
import { type KanbanColumnId, type KanbanItemOrder } from './models/kanban'
import { WorkItem } from './models/WorkItem'
import { recordExecutionProposalRun, recordImplementationPlanRun } from './models/agentRuns'
import KanbanView from './views/KanbanView'
import ProjectsView from './views/ProjectsView'
import WorkbenchLayout from './components/WorkbenchLayout'
import type { AgentRunSnapshot } from '../../shared/agentRuns'
import type { ConversationModelTarget } from '../../shared/conversations'
import { useCallback, useEffect, useRef, useState } from 'react'
import ConversationView, { type ConversationSelection } from './views/ConversationView'
import type { ProjectReply, ProjectRequest } from '../../shared/projects'
import { getLatestImplementationPlanTarget } from '../../shared/workItemTimeline'
import type { ProjectCheck } from '../../shared/checks'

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
  onBack,
  onSelectionChange,
  projects,
  refresh,
  selection,
  source
}: {
  onBack: () => void
  onSelectionChange: (selection: ConversationSelection) => void
  projects: Project[]
  refresh: () => Promise<void>
  selection: ConversationSelection
  source: 'chat' | 'project'
}): React.JSX.Element {
  return (
    <ConversationView
      conversationId={selection.conversationId}
      onBack={onBack}
      onConversationChange={onSelectionChange}
      onProjectChange={(projectId) => onSelectionChange({ conversationId: null, projectId })}
      onWorkItemsChange={refresh}
      project={projects.find(({ id }) => id === selection.projectId)}
      projects={projects}
      source={source}
    />
  )
}

function ProjectWorkspace({
  onOpenConversation,
  project,
  state
}: {
  onOpenConversation: (conversationId?: string) => void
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
      onDeleteWorkItem={state.deleteWorkItem}
      onDecideImplementationPlan={state.decideImplementationPlan}
      onEditProject={(name, description, color, checks) =>
        state.editProject(project, name, description, color, checks)
      }
      onEditWorkItem={state.editWorkItem}
      onGenerateExecutionProposal={state.generateExecutionProposal}
      onGenerateImplementationPlan={state.generateImplementationPlan}
      onMoveWorkItem={state.moveWorkItem}
      onOpenConversation={onOpenConversation}
      onResetWorkItem={state.resetWorkItem}
      onReturnToProjects={() => state.setSelectedProject(null)}
      project={project}
      workItems={state.workItems.filter((workItem) => workItem.projectId === project.id)}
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

  const openWorkspace = (): void => setConversationSource(null)
  const openConversations = (): void => setConversationSource('chat')
  const renderWorkbench = (
    content: React.ReactNode,
    context: string,
    currentView: 'conversations' | 'workspace'
  ): React.JSX.Element => (
    <WorkbenchLayout
      context={context}
      currentView={currentView}
      onOpenConversations={openConversations}
      onOpenWorkspace={openWorkspace}
    >
      {content}
    </WorkbenchLayout>
  )

  if (state.persistenceError)
    return renderWorkbench(
      <main role="alert">{state.persistenceError}</main>,
      'Workspace',
      'workspace'
    )
  if (!state.isLoaded)
    return renderWorkbench(<main>Loading saved state…</main>, 'Workspace', 'workspace')

  if (conversationSource) {
    return renderWorkbench(
      <ConversationWorkspace
        onBack={() => setConversationSource(null)}
        onSelectionChange={setConversationSelection}
        projects={state.projects}
        refresh={state.refresh}
        selection={conversationSelection}
        source={conversationSource}
      />,
      project?.name ?? 'Conversations',
      'conversations'
    )
  }

  if (project) {
    return renderWorkbench(
      <ProjectWorkspace
        onOpenConversation={(conversationId) => {
          if (conversationId || conversationSelection.projectId !== project.id)
            setConversationSelection({
              conversationId: conversationId ?? null,
              projectId: project.id
            })
          setConversationSource('project')
        }}
        project={project}
        state={state}
      />,
      project.name,
      'workspace'
    )
  }

  return renderWorkbench(
    <ProjectsView
      onCreateProject={state.createProject}
      onOpenChat={openConversations}
      onOpenProject={state.setSelectedProject}
      projects={state.projects}
    />,
    'All projects',
    'workspace'
  )
}

export default function App(): React.JSX.Element {
  return <Workspace />
}
