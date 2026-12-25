import { Stack, Text, Title } from '@mantine/core'
import { lazy, memo, Suspense, useCallback } from 'react'
import type { ConversationSummary } from '../../../shared/conversations'
import type { TabContent, WorkbenchTab } from '../models/workbenchTabs'
import type { WorkItem } from '../models/WorkItem'
import ConversationView from '../views/ConversationView'
import IdeasView from '../views/IdeasView'
import type { ConversationSelection } from '../components/conversations/useConversation'
import type { SupportingPanelSection } from '../components/workbench/supportingPanelContext'
import type { RegisterIdeaSections, Workbench } from './useWorkbench'
import type { WorkItemConversationIds } from '../components/workItems/WorkItemConversations'
import { ideaStore, projectStore, workItemStore } from '../components/workbench/entityStores'
import { useEntity } from '../components/workbench/useEntityStore'
import { useTabActive } from '../components/workbench/tabContext'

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
  const active = useTabActive()
  const idea = useEntity(ideaStore, props.entityId, active)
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
  const active = useTabActive()
  const project = useEntity(projectStore, props.projectId ?? '', active)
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
      project={project}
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
  const active = useTabActive()
  const project = useEntity(projectStore, props.entityId, active)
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
  const { editProject, deleteProject } = props.workbench.projects
  const active = useTabActive()
  const project = useEntity(projectStore, props.entityId, active)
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
  const active = useTabActive()
  const workItem = useEntity(workItemStore, props.entityId, active)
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

function WorkbenchTabContentView(props: Parameters<typeof TabContentView>[0]): React.JSX.Element {
  return (
    <Suspense fallback={<Text p="md">Loading view...</Text>}>
      <TabContentView {...props} />
    </Suspense>
  )
}

// Keep unrelated records from invalidating tabs while preserving their local editor state.
export const WorkbenchTabContent = memo(WorkbenchTabContentView, (previous, next) => {
  if (
    previous.tab !== next.tab ||
    previous.inner !== next.inner ||
    previous.onIdeaSections !== next.onIdeaSections
  )
    return false
  const content = next.tab.content
  const before = previous.workbench
  const after = next.workbench
  const sameRecord = <T extends { id: string }>(a: T[], b: T[], id: string | null): boolean =>
    a.find((item) => item.id === id) === b.find((item) => item.id === id)
  const sameSelection = <T,>(a: T[], b: T[], select: (item: T) => boolean): boolean => {
    if (a === b) return true
    const left = a.filter(select)
    const right = b.filter(select)
    return left.length === right.length && left.every((item, index) => item === right[index])
  }
  switch (content.kind) {
    case 'inbox':
      return true
    case 'conversation':
      return (
        sameRecord(before.projects.projects, after.projects.projects, content.projectId) &&
        before.projects.workItems === after.projects.workItems
      )
    case 'projectEditor':
      return sameRecord(before.projects.projects, after.projects.projects, content.entityId)
    case 'project':
      return (
        before.projects.projects === after.projects.projects &&
        sameSelection(
          before.projects.workItems,
          after.projects.workItems,
          (item) => item.projectId === content.entityId
        )
      )
    case 'workItem': {
      const item = after.projects.workItems.find(({ id }) => id === content.entityId)
      return (
        sameRecord(before.projects.workItems, after.projects.workItems, content.entityId) &&
        sameRecord(before.projects.projects, after.projects.projects, item?.projectId ?? null) &&
        sameRecord(
          before.ideas.ideas,
          after.ideas.ideas,
          item?.sourceSpecification?.ideaId ?? null
        ) &&
        sameSelection(
          before.conversations.conversations,
          after.conversations.conversations,
          (conversation) => conversation.workItemId === content.entityId
        )
      )
    }
    default:
      return false
  }
})
