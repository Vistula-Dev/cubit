import { Project } from './models/Project'
import {
  kanbanColumns,
  recordKanbanMove,
  type KanbanColumnId,
  type KanbanItemOrder
} from './models/kanban'
import { WorkItem } from './models/WorkItem'
import { recordExecutionProposalRun } from './models/agentRuns'
import KanbanView from './views/KanbanView'
import ProjectsView from './views/ProjectsView'
import ProviderSettings from './components/ProviderSettings'
import type { PersistedAppState } from '../../main/persistence/PersistenceService'
import type { ExecutionProposalRunSnapshot } from '../../shared/agentRuns'
import { useCallback, useEffect, useRef, useState } from 'react'

interface AppState {
  agentRuns: ExecutionProposalRunSnapshot[]
  cancelAgentRun: (runId: string) => void
  createProject: (
    name: string,
    description: string,
    color: string,
    repositoryLocation: string
  ) => void
  createWorkItem: (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => void
  deleteProject: (project: Project) => void
  deleteWorkItem: (workItem: WorkItem) => void
  editProject: (
    project: Project,
    name: string,
    description: string,
    color: string,
    repositoryLocation: string
  ) => void
  editWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => void
  moveWorkItem: (workItemId: string, columnId: KanbanColumnId, itemOrder: KanbanItemOrder) => void
  generateExecutionProposal: (
    workItem: WorkItem,
    name: string,
    description: string,
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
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
  const [agentRuns, setAgentRuns] = useState<ExecutionProposalRunSnapshot[]>([])
  const projectsRef = useRef(projects)
  const workItemsRef = useRef(workItems)

  const persist = useCallback((nextProjects: Project[], nextWorkItems: WorkItem[]): void => {
    const state: PersistedAppState = {
      projects: nextProjects.map(({ id, name, description, color, repositoryLocation }) => ({
        id,
        name,
        description,
        color,
        repositoryLocation
      })),
      workItems: nextWorkItems.map(
        ({ id, projectId, name, description, assistanceMode, ordering, timeline }) => ({
          id,
          projectId,
          name,
          description,
          assistanceMode,
          ordering,
          timeline: [...timeline]
        })
      )
    }
    void window.api.persistence
      .save(state)
      .then((result) => {
        if (!result.ok) setPersistenceError(result.error.message)
      })
      .catch(() => setPersistenceError('Could not save application state.'))
  }, [])

  const receiveAgentRun = useCallback(
    (snapshot: ExecutionProposalRunSnapshot): void => {
      const workItem = workItemsRef.current.find(({ id }) => id === snapshot.workItemId)
      if (!workItem) return
      setAgentRuns((current) => [
        ...current.filter(({ workItemId }) => workItemId !== snapshot.workItemId),
        snapshot
      ])
      if (!recordExecutionProposalRun(workItem, snapshot)) return
      const nextWorkItems = [...workItemsRef.current]
      workItemsRef.current = nextWorkItems
      setWorkItems(nextWorkItems)
      persist(projectsRef.current, nextWorkItems)
    },
    [persist]
  )

  useEffect(() => {
    let isCurrent = true
    void window.api.persistence
      .load()
      .then((result) => {
        if (!isCurrent) return
        if (!result.ok) {
          setPersistenceError(result.error.message)
          return
        }
        setProjects(
          (projectsRef.current = result.value.projects.map(
            ({ id, name, description, color, repositoryLocation }) =>
              new Project(name, description, color, repositoryLocation, id)
          ))
        )
        setWorkItems(
          (workItemsRef.current = result.value.workItems.map(
            ({ id, projectId, name, description, assistanceMode, ordering, timeline }) =>
              new WorkItem(projectId, name, description, assistanceMode, ordering, id, timeline)
          ))
        )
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
        .then(({ runs }) => runs.forEach(receiveAgentRun))
    return unsubscribe
  }, [isLoaded, receiveAgentRun])

  const createProject = (
    name: string,
    description: string,
    color: string,
    repositoryLocation: string
  ): void => {
    const project = new Project(name, description, color, repositoryLocation)
    const nextProjects = [...projects, project]
    projectsRef.current = nextProjects
    setProjects(nextProjects)
    persist(nextProjects, workItems)
  }

  const editProject = (
    project: Project,
    name: string,
    description: string,
    color: string,
    repositoryLocation: string
  ): void => {
    project.edit(name, description, color, repositoryLocation)
    const nextProjects = [...projects]
    projectsRef.current = nextProjects
    setProjects(nextProjects)
    persist(nextProjects, workItems)
  }

  const deleteProject = (project: Project): void => {
    const deletedWorkItemIds = new Set(
      workItems.filter(({ projectId }) => projectId === project.id).map(({ id }) => id)
    )
    deletedWorkItemIds.forEach(
      (workItemId) => void window.api.agentRuns.request({ action: 'discard', workItemId })
    )
    setAgentRuns((current) =>
      current.filter(({ workItemId }) => !deletedWorkItemIds.has(workItemId))
    )
    const nextProjects = projects.filter(({ id }) => id !== project.id)
    const nextWorkItems = workItems.filter((workItem) => workItem.projectId !== project.id)
    projectsRef.current = nextProjects
    workItemsRef.current = nextWorkItems
    setProjects(nextProjects)
    setWorkItems(nextWorkItems)
    setSelectedProject(null)
    persist(nextProjects, nextWorkItems)
  }

  const deleteWorkItem = (workItem: WorkItem): void => {
    void window.api.agentRuns.request({ action: 'discard', workItemId: workItem.id })
    setAgentRuns((current) => current.filter(({ workItemId }) => workItemId !== workItem.id))
    const nextWorkItems = workItems.filter(({ id }) => id !== workItem.id)
    workItemsRef.current = nextWorkItems
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
  }

  const createWorkItem = (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ): void => {
    const ordering =
      Math.max(
        -1,
        ...workItems
          .filter(
            ({ lifecycleState, projectId }) =>
              lifecycleState === 'draft' && projectId === project.id
          )
          .map(({ ordering }) => ordering)
      ) + 1
    const nextWorkItems = [
      ...workItems,
      WorkItem.create(project.id, name, description, assistanceMode, ordering)
    ]
    workItemsRef.current = nextWorkItems
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
  }

  const editWorkItem = (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ): void => {
    workItem.edit(name, description, assistanceMode)
    const nextWorkItems = [...workItems]
    workItemsRef.current = nextWorkItems
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
  }

  const moveWorkItem = (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ): void => {
    const workItem = workItems.find(({ id }) => id === workItemId)
    if (!workItem || !recordKanbanMove(workItem, columnId)) return
    kanbanColumns.forEach(({ id: columnId }) => {
      itemOrder[columnId].forEach((id, ordering) => {
        const item = workItems.find(
          (candidate) => candidate.id === id && candidate.projectId === workItem.projectId
        )
        item?.setOrdering(ordering)
      })
    })
    const nextWorkItems = [...workItems]
    workItemsRef.current = nextWorkItems
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
  }

  const generateExecutionProposal = async (
    workItem: WorkItem,
    name: string,
    description: string,
    provider: 'ollama' | 'lmstudio',
    model: string
  ): Promise<string | null> => {
    const project = projectsRef.current.find(({ id }) => id === workItem.projectId)
    if (!workItem.assistanceMode || !project?.repositoryLocation)
      return 'This assisted Work Item needs a project repository.'
    const runId = crypto.randomUUID()
    receiveAgentRun({ runId, workItemId: workItem.id, status: 'running' })
    try {
      const reply = await window.api.agentRuns.request({
        action: 'startExecutionProposal',
        runId,
        workItemId: workItem.id,
        workItemName: name,
        workItemDescription: description,
        provider,
        model,
        cwd: project.repositoryLocation
      })
      reply.runs.forEach(receiveAgentRun)
      if (reply.accepted) return null
      const message = reply.error ?? 'Execution proposal generation could not start.'
      receiveAgentRun({ runId, workItemId: workItem.id, status: 'failed', message })
      return message
    } catch {
      const message = 'Agent Run controls are unavailable. Open this application in Electron.'
      receiveAgentRun({ runId, workItemId: workItem.id, status: 'failed', message })
      return message
    }
  }

  const cancelAgentRun = (runId: string): void => {
    void window.api.agentRuns
      .request({ action: 'cancel', runId })
      .then(({ runs }) => runs.forEach(receiveAgentRun))
  }

  return {
    agentRuns,
    cancelAgentRun,
    createProject,
    createWorkItem,
    deleteProject,
    deleteWorkItem,
    editProject,
    editWorkItem,
    generateExecutionProposal,
    moveWorkItem,
    projects,
    persistenceError,
    selectedProject,
    setSelectedProject,
    isLoaded,
    workItems
  }
}

function Workspace(): React.JSX.Element {
  const state = useAppState()
  const project = state.selectedProject

  if (state.persistenceError) return <main role="alert">{state.persistenceError}</main>
  if (!state.isLoaded) return <main>Loading saved state…</main>

  if (project) {
    return (
      <KanbanView
        agentRuns={state.agentRuns}
        onCreateWorkItem={(name, description, assistanceMode) =>
          state.createWorkItem(project, name, description, assistanceMode)
        }
        onDeleteProject={() => state.deleteProject(project)}
        onDeleteWorkItem={state.deleteWorkItem}
        onCancelAgentRun={state.cancelAgentRun}
        onEditProject={(name, description, color, repositoryLocation) =>
          state.editProject(project, name, description, color, repositoryLocation)
        }
        onEditWorkItem={state.editWorkItem}
        onMoveWorkItem={state.moveWorkItem}
        onGenerateExecutionProposal={state.generateExecutionProposal}
        onReturnToProjects={() => state.setSelectedProject(null)}
        project={project}
        workItems={state.workItems.filter((workItem) => workItem.projectId === project.id)}
      />
    )
  }

  return (
    <ProjectsView
      onCreateProject={state.createProject}
      onOpenProject={state.setSelectedProject}
      projects={state.projects}
    />
  )
}

export default function App(): React.JSX.Element {
  return (
    <>
      <ProviderSettings />
      <Workspace />
    </>
  )
}
