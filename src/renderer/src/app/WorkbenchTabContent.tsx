import { Stack, Text, Title } from '@mantine/core'
import { lazy, Suspense, useCallback } from 'react'
import type { ConversationSummary } from '../../../shared/conversations'
import type { TabContent, WorkbenchTab } from '../models/workbenchTabs'
import type { WorkItem } from '../models/WorkItem'
import ConversationView from '../views/ConversationView'
import IdeasView from '../views/IdeasView'
import type { ConversationSelection } from '../components/conversations/useConversation'
import type { SupportingPanelSection } from '../components/workbench/supportingPanelContext'
import type { RegisterIdeaSections, Workbench } from './useWorkbench'
import type { WorkItemConversationIds } from '../components/workItems/WorkItemConversations'

const IdeaView = lazy(() => import('../views/IdeaView'))
const KanbanView = lazy(() => import('../views/KanbanView'))
const ProjectEditorView = lazy(() => import('../views/ProjectEditorView'))
const WorkItemView = lazy(() => import('../views/WorkItemView'))

interface TabProps {
  tab: WorkbenchTab
  workbench: Workbench
}

interface EntityTabProps extends TabProps {
  entityId: string
}

/** Opens content from a tab, reusing that tab's group. */
function openFrom(
  { tab, workbench }: TabProps,
  content: TabContent,
  permanent: boolean | undefined
): void {
  workbench.tabs.open(content, permanent, tab.id)
}

function workItemConversationIds(
  workItemId: string,
  conversations: ConversationSummary[]
): WorkItemConversationIds {
  const linked = conversations.filter((conversation) => conversation.workItemId === workItemId)
  const idFor = (match: (purpose: ConversationSummary['purpose']) => boolean): string | null =>
    linked.find(({ purpose }) => match(purpose))?.id ?? null
  return {
    planning: idFor((purpose) => purpose !== 'implementation' && purpose !== 'review'),
    implementation: idFor((purpose) => purpose === 'implementation'),
    review: idFor((purpose) => purpose === 'review')
  }
}

function InboxTab(): React.JSX.Element {
  return (
    <main className="mx-auto max-w-4xl">
      <Stack>
        <Title order={1}>Inbox</Title>
        <Text>Items requiring attention will appear here.</Text>
      </Stack>
    </main>
  )
}

function IdeaTab({
  viewId,
  onSections,
  ...props
}: EntityTabProps & {
  viewId: string
  onSections: RegisterIdeaSections
}): React.JSX.Element | null {
  const { projects, ideas } = props.workbench
  const registerSections = useCallback(
    (sections: SupportingPanelSection[] | null) => onSections(viewId, sections),
    [onSections, viewId]
  )
  const idea = ideas.ideas.find(({ id }) => id === props.entityId)
  return idea ? (
    <IdeaView
      idea={idea}
      state={ideas}
      projects={projects.projects}
      workItems={projects.workItems}
      onCreateProject={projects.createProject}
      onOpenWorkItem={(entityId) => openFrom(props, { kind: 'workItem', entityId }, true)}
      onSections={registerSections}
    />
  ) : null
}

function ConversationTab(
  props: TabProps & { conversationId: string | null; projectId: string | null }
): React.JSX.Element {
  const { projects, tabs } = props.workbench
  const { adoptConversation } = tabs
  const tabId = props.tab.id
  const onSelectionChange = useCallback(
    ({ conversationId, projectId }: ConversationSelection): void => {
      if (conversationId) adoptConversation(tabId, conversationId, projectId)
    },
    [tabId, adoptConversation]
  )
  return (
    <ConversationView
      conversationId={props.conversationId}
      project={projects.projects.find(({ id }) => id === props.projectId)}
      onConversationChange={onSelectionChange}
      onOpenWorkItem={(entityId) => {
        if (projects.workItems.some(({ id }) => id === entityId))
          openFrom(props, { kind: 'workItem', entityId }, false)
      }}
    />
  )
}

function ProjectTab(props: EntityTabProps): React.JSX.Element | null {
  const { projects, workItems, createWorkItem, moveWorkItem } = props.workbench.projects
  const project = projects.find(({ id }) => id === props.entityId)
  return project ? (
    <KanbanView
      project={project}
      projects={projects}
      workItems={workItems.filter(({ projectId }) => projectId === project.id)}
      onCreateWorkItem={createWorkItem}
      onMoveWorkItem={moveWorkItem}
      onEditProject={() => openFrom(props, { kind: 'projectEditor', entityId: project.id }, false)}
      onOpenWorkItem={({ id }: WorkItem, permanent) =>
        openFrom(props, { kind: 'workItem', entityId: id }, permanent)
      }
    />
  ) : null
}

function ProjectEditorTab(props: EntityTabProps): React.JSX.Element | null {
  const { projects, editProject, deleteProject } = props.workbench.projects
  const project = projects.find(({ id }) => id === props.entityId)
  return project ? (
    <ProjectEditorView
      project={project}
      onBack={(permanent) => openFrom(props, { kind: 'project', entityId: project.id }, permanent)}
      onDelete={() => deleteProject(project)}
      onEdit={(draft) => editProject(project, draft)}
    />
  ) : null
}

function WorkItemTab(props: EntityTabProps): React.JSX.Element | null {
  const { projects, ideas, conversations } = props.workbench
  const workItem = projects.workItems.find(({ id }) => id === props.entityId)
  if (!workItem) return null
  const { projectId } = workItem
  return (
    <WorkItemView
      key={workItem.id}
      workItem={workItem}
      projectName={projects.projects.find(({ id }) => id === projectId)?.name ?? 'Project'}
      ideaName={ideas.ideas.find(({ id }) => id === workItem.sourceSpecification?.ideaId)?.title}
      conversationIds={workItemConversationIds(workItem.id, conversations.conversations)}
      onClose={(permanent) => openFrom(props, { kind: 'project', entityId: projectId }, permanent)}
      onDelete={() => void projects.deleteWorkItem(workItem)}
      onEdit={(draft) => projects.editWorkItem(workItem, draft)}
      onOpenIdea={(entityId) => openFrom(props, { kind: 'idea', entityId }, true)}
      onOpenConversation={(entityId) =>
        openFrom(props, { kind: 'conversation', entityId, projectId }, false)
      }
    />
  )
}

function TabContentView({
  inner,
  onIdeaSections,
  ...props
}: TabProps & {
  inner: boolean
  onIdeaSections: RegisterIdeaSections
}): React.JSX.Element | null {
  const { tab, workbench } = props
  const { content } = tab
  switch (content.kind) {
    case 'supporting':
      return null
    case 'inbox':
      return <InboxTab />
    case 'ideas':
      return (
        <IdeasView
          state={workbench.ideas}
          projects={workbench.projects.projects}
          onOpen={(entityId) => openFrom(props, { kind: 'idea', entityId }, true)}
        />
      )
    case 'idea':
      return (
        <IdeaTab
          {...props}
          entityId={content.entityId}
          viewId={inner ? `${tab.id}:inner` : tab.id}
          onSections={onIdeaSections}
        />
      )
    case 'conversation':
      return (
        <ConversationTab
          {...props}
          conversationId={content.entityId}
          projectId={content.projectId}
        />
      )
    case 'project':
      return <ProjectTab {...props} entityId={content.entityId} />
    case 'projectEditor':
      return <ProjectEditorTab {...props} entityId={content.entityId} />
    case 'workItem':
      return <WorkItemTab {...props} entityId={content.entityId} />
  }
}

export function WorkbenchTabContent(
  props: Parameters<typeof TabContentView>[0]
): React.JSX.Element {
  return (
    <Suspense fallback={<Text p="md">Loading view...</Text>}>
      <TabContentView {...props} />
    </Suspense>
  )
}
