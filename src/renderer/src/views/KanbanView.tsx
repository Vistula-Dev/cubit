import { savedFlag } from '../utils/savedValues'
import { TaskSourceContext } from '../integrations/taskSources/taskSourceContext'
import { IssueBoardRefresh } from '../integrations/github/IssueBrowser'
import type { CreateWorkItemRequest } from '../../../shared/projects'
import { ClickUpBoardRefresh } from '../integrations/clickup/ClickUpBoardRefresh'
import { ActionIcon, Box, Button, Group, Stack, Text, Title } from '@mantine/core'
import { PencilSimpleIcon } from '@phosphor-icons/react'
import { WorkItemCreationMenu } from '../integrations/WorkItemCreationMenu'
import { CreateWorkItemModal } from '../components/workItems/CreateWorkItemModal'
import { ArchivedWorkItems } from '../components/workItems/ArchivedWorkItems'
import { RepositoryNotice } from '../components/projects/RepositoryNotice'
import { KanbanBoard } from '../components/workItems/KanbanBoard'
import type { KanbanColumnId, KanbanItemOrder } from '../models/kanban'
import type { Project } from '../../../shared/projects'
import type { WorkItem } from '../models/WorkItem'
import { projectDescriptionLimit, truncateDescription } from '../utils/truncateDescription'
import { useTabValue } from '../components/workbench/tabContext'

interface KanbanViewProps {
  onCreateWorkItem: (request: CreateWorkItemRequest) => Promise<string | null>
  onEditProject: () => void
  onMoveWorkItem: (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ) => Promise<void>
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
  project: Project
  projects: Project[]
  workItems: WorkItem[]
}

interface ProjectHeaderProps {
  onEdit: () => void
  project: Project
}

function ProjectDescription({ description }: { description: string }): React.JSX.Element {
  const [expanded, setExpanded] = useTabValue('project-description-expanded', savedFlag, false)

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

function ProjectHeader({ onEdit, project }: ProjectHeaderProps): React.JSX.Element {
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
      </header>
    </Stack>
  )
}

function KanbanActions({
  projectId,
  children,
  onCreate
}: {
  projectId: string
  children: React.ReactNode
  onCreate: () => void
}): React.JSX.Element {
  return (
    <Group gap="sm" mb="sm">
      <WorkItemCreationMenu projectId={projectId} onCreate={onCreate} />
      {children}
      <ClickUpBoardRefresh projectId={projectId} />
      <TaskSourceContext.Provider value="github">
        <IssueBoardRefresh projectId={projectId} />
      </TaskSourceContext.Provider>
    </Group>
  )
}

function KanbanView({
  onCreateWorkItem,
  onEditProject,
  onMoveWorkItem,
  onOpenWorkItem,
  project,
  projects,
  workItems
}: KanbanViewProps): React.JSX.Element {
  const [creatingWorkItem, setCreatingWorkItem] = useTabValue(
    'creating-work-item',
    savedFlag,
    false
  )
  return (
    <main className="mx-auto w-full max-w-7xl">
      <ProjectHeader onEdit={onEditProject} project={project} />
      <Box mt="md" pt="sm" style={{ borderTop: `2px solid ${project.color}` }}>
        <RepositoryNotice key={project.id} projectId={project.id} />
        <KanbanActions projectId={project.id} onCreate={() => setCreatingWorkItem(true)}>
          <ArchivedWorkItems
            items={workItems.filter((item) => item.archivedAt)}
            onOpen={onOpenWorkItem}
          />
        </KanbanActions>
        <KanbanBoard
          onMoveWorkItem={onMoveWorkItem}
          onOpenWorkItem={onOpenWorkItem}
          workItems={workItems.filter((item) => !item.archivedAt)}
        />
      </Box>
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
