import type { CreateWorkItemRequest } from '../../../shared/projects'
import {
  ActionIcon,
  Box,
  Button,
  Group,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { ChatCircleTextIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import { CreateWorkItemModal } from '@renderer/components/CreateWorkItemModal'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import KanbanBoard from '@renderer/components/KanbanBoard'
import { type KanbanColumnId, type KanbanItemOrder } from '@renderer/models/kanban'
import { ProjectFormFields } from '@renderer/components/ProjectFormFields'
import { Project } from '@renderer/models/Project'
import { WorkItem } from '@renderer/models/WorkItem'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'
import { AutomationView } from '@renderer/views/AutomationView'
import { TerminalView } from '@renderer/views/TerminalView'
import { TabContext, useTabActive, useTabGuard, useTabValue } from '../components/tabContext'
import { useContext, useState, type SubmitEvent } from 'react'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import type { ConversationModelTarget } from '../../../shared/conversations'
import type { ProjectCheck } from '../../../shared/checks'
import { ProjectChecksInput } from '@renderer/components/ProjectChecksInput'

interface KanbanViewProps {
  agentRuns: AgentRunSnapshot[]
  onCancelAgentRun: (runId: string) => void
  onCreateWorkItem: (request: CreateWorkItemRequest) => Promise<string | null>
  projects: Project[]
  onDeleteProject: () => Promise<void>
  onDecideImplementationPlan: (
    workItem: WorkItem,
    decision: 'accept' | 'reject',
    comment?: string
  ) => Promise<string | null>
  onEditProject: (
    name: string,
    description: string,
    color: string,
    checks: ProjectCheck[]
  ) => Promise<string | null>
  onMoveWorkItem: (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ) => Promise<void>
  onGenerateExecutionProposal: (
    workItem: WorkItem,
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  onGenerateImplementationPlan: (
    workItem: WorkItem,
    target: ConversationModelTarget
  ) => Promise<string | null>
  onOpenConversation: (conversationId?: string) => void
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
  onResetWorkItem: (workItem: WorkItem) => Promise<void>
  project: Project
  workItems: WorkItem[]
}

interface EditProjectModalProps {
  onClose: () => void
  onDeleteProject: () => Promise<void>
  onEditProject: (
    name: string,
    description: string,
    color: string,
    checks: ProjectCheck[]
  ) => Promise<string | null>
  opened: boolean
  project: Project
}

interface ProjectHeaderProps {
  onConversation: () => void
  onEdit: () => void
  project: Project
}

type ProjectViewMode = 'kanban' | 'automation' | 'terminal'

function EditProjectModal({
  onClose,
  onDeleteProject,
  onEditProject,
  opened,
  project
}: EditProjectModalProps): React.JSX.Element {
  const active = useTabActive()
  const [name, setName] = useTabValue('project-name', project.name)
  const [nameError, setNameError] = useState<string>()
  const [description, setDescription] = useTabValue('project-description', project.description)
  const [color, setColor] = useTabValue('project-color', project.color)
  const [checks, setChecks] = useTabValue('project-checks', project.checks)

  const dirty =
    name !== project.name ||
    description !== project.description ||
    color !== project.color ||
    JSON.stringify(checks) !== JSON.stringify(project.checks)
  const discard = (): void => {
    setName(project.name)
    setDescription(project.description)
    setColor(project.color)
    setChecks(project.checks)
  }
  const save = async (): Promise<string | null> => {
    if (!name.trim()) return 'Project name is required'
    return onEditProject(name.trim(), description, color, checks)
  }
  useTabGuard('project-edit', { dirty, save, discard })
  const close = (): void => {
    setNameError(undefined)
    onClose()
  }

  const updateProject = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Project name is required')
      return
    }

    const error = await save()
    if (error) {
      setNameError(error)
      return
    }
    onClose()
  }

  return (
    <Modal
      centered
      onClose={close}
      opened={opened && active}
      removeScrollProps={{ removeScrollBar: false }}
      title="Edit Project"
    >
      <form onSubmit={updateProject}>
        <Stack>
          <ProjectFormFields
            color={color}
            description={description}
            descriptionMinRows={6}
            name={name}
            nameError={nameError}
            onDescriptionChange={setDescription}
            onColorChange={setColor}
            onNameChange={(nextName) => {
              setName(nextName)
              setNameError(undefined)
            }}
          />
          <ProjectChecksInput checks={checks} onChange={setChecks} />
          <Button type="submit">Update Project</Button>
          <DeleteConfirmationControl
            confirmationText="Delete this project permanently? This will also discard all associated work items and runs."
            label="Delete Project"
            onDelete={onDeleteProject}
          />
        </Stack>
      </form>
    </Modal>
  )
}

function ProjectDescription({ description }: { description: string }): React.JSX.Element {
  const [expanded, setExpanded] = useTabValue('project-description-expanded', false)

  return (
    <>
      <Text mt="xs" ta="justify">
        {expanded ? description : truncateDescription(description, projectDescriptionLimit)}
      </Text>
      {description.length > projectDescriptionLimit && (
        <Button
          className="hover:!bg-background-secondary"
          onClick={() => setExpanded((current) => !current)}
          size="compact-sm"
          style={{ color: 'var(--color-foreground)' }}
          variant="transparent"
        >
          {expanded ? 'Show less' : 'Show more'}
        </Button>
      )}
    </>
  )
}

function ProjectHeader({ onConversation, onEdit, project }: ProjectHeaderProps): React.JSX.Element {
  return (
    <Stack gap="xs">
      <header>
        <Group gap="xs">
          <Title order={1} style={{ color: project.color }}>
            {project.name}
          </Title>
          <ActionIcon
            aria-label="Edit project"
            onClick={onEdit}
            style={{ color: 'var(--color-foreground-secondary)' }}
            variant="transparent"
          >
            <PencilSimpleIcon size={20} weight="bold" />
          </ActionIcon>
        </Group>
        {project.description && <ProjectDescription description={project.description} />}
        <Button leftSection={<ChatCircleTextIcon aria-hidden />} mt="md" onClick={onConversation}>
          Open Conversation
        </Button>
      </header>
    </Stack>
  )
}

function KanbanView({
  agentRuns,
  onCancelAgentRun,
  onCreateWorkItem,
  onDeleteProject,
  onDecideImplementationPlan,
  onEditProject,
  onMoveWorkItem,
  onGenerateExecutionProposal,
  onGenerateImplementationPlan,
  onOpenConversation,
  onOpenWorkItem,
  onResetWorkItem,
  project,
  projects,
  workItems
}: KanbanViewProps): React.JSX.Element {
  const [creatingWorkItem, setCreatingWorkItem] = useTabValue('creating-work-item', false)
  const [editingProject, setEditingProject] = useTabValue('editing-project', false)
  const [viewMode, setViewMode] = useTabValue<ProjectViewMode>('project-view', 'kanban')
  const context = useContext(TabContext)
  const comments = Object.entries(context?.values ?? {}).filter(
    ([key, value]) => key.startsWith('gate-comment-') && typeof value === 'string' && value.trim()
  )
  useTabGuard('gate-comments', {
    dirty: !!comments.length,
    discard: () => comments.forEach(([key]) => context?.setValue(key, ''))
  })

  return (
    <main className="mx-auto w-full max-w-7xl">
      <ProjectHeader
        onConversation={() => onOpenConversation()}
        onEdit={() => setEditingProject(true)}
        project={project}
      />
      <Group justify="flex-end" mt="md">
        <SegmentedControl
          aria-label="Project view"
          data={[
            { label: 'Kanban', value: 'kanban' },
            { label: 'Automation', value: 'automation' },
            { label: 'Terminal', value: 'terminal' }
          ]}
          onChange={(value) => setViewMode(value as ProjectViewMode)}
          styles={{
            indicator: { backgroundColor: 'var(--color-background)' },
            label: { color: 'var(--color-foreground)' },
            root: { backgroundColor: 'var(--color-background-secondary)' }
          }}
          value={viewMode}
        />
      </Group>
      <Box mt="md" pt="xs" style={{ borderTop: `2px solid ${project.color}` }}>
        {viewMode === 'kanban' ? (
          <KanbanBoard
            onCreateWorkItem={() => setCreatingWorkItem(true)}
            onMoveWorkItem={onMoveWorkItem}
            onOpenWorkItem={onOpenWorkItem}
            workItems={workItems}
          />
        ) : viewMode === 'automation' ? (
          <AutomationView
            agentRuns={agentRuns}
            hasRepository={Boolean(project.repositoryLocation)}
            onCancelAgentRun={onCancelAgentRun}
            onDecideImplementationPlan={onDecideImplementationPlan}
            onGenerateExecutionProposal={(workItem, provider, model) =>
              onGenerateExecutionProposal(workItem, provider, model)
            }
            onGenerateImplementationPlan={onGenerateImplementationPlan}
            onOpenImplementation={async (workItem) => {
              try {
                const reply = await window.api.conversations.request({
                  action: 'bindWorkItem',
                  workItemId: workItem.id
                })
                if (!reply.ok) return reply.error
                if (!reply.conversation) return 'Implementation Conversation could not be opened.'
                onOpenConversation(reply.conversation.id)
                return null
              } catch {
                return 'Implementation controls are unavailable.'
              }
            }}
            onResetWorkItem={onResetWorkItem}
            workItems={workItems}
          />
        ) : (
          <TerminalView workItems={workItems} />
        )}
      </Box>
      <EditProjectModal
        onClose={() => setEditingProject(false)}
        onDeleteProject={onDeleteProject}
        onEditProject={onEditProject}
        opened={editingProject}
        project={project}
      />
      <CreateWorkItemModal
        onClose={() => setCreatingWorkItem(false)}
        onCreate={onCreateWorkItem}
        projectId={project.id}
        projects={projects}
        opened={creatingWorkItem}
      />
    </main>
  )
}

export default KanbanView
