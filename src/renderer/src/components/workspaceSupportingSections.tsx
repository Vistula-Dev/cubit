import { ImplementationPlans } from './ImplementationPlans'
import type { Conversation } from '../../../shared/conversations'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import type { Project } from '../models/Project'
import type { WorkItem } from '../models/WorkItem'
import type { WorkspaceTab } from '../models/workspaceTabs'
import {
  ConversationChanges,
  ConversationFiles,
  ConversationTaskContext
} from './ConversationSupport'
import { KanbanAttention, KanbanOverview } from './KanbanSupport'
import { conversationToolSections } from './conversationToolSections'
import { GitHubPullRequestPanel } from '../integrations/github/GitHubWorkItem'
import type { SupportingPanelSection } from './supportingPanelContext'

interface WorkspaceSupportingContext {
  tab?: WorkspaceTab
  projects: Project[]
  workItems: WorkItem[]
  conversations: Conversation[]
  runs: AgentRunSnapshot[]
  onOpenWorkItem: (item: WorkItem) => void
}

function conversationSections(context: WorkspaceSupportingContext): SupportingPanelSection[] {
  const { tab, conversations, projects, workItems, runs, onOpenWorkItem } = context
  if (tab?.content.kind !== 'conversation') return []
  const { entityId, projectId } = tab.content
  const conversation = conversations.find(({ id }) => id === entityId)
  const project = projects.find(({ id }) => id === projectId)
  const workItem = workItems.find(({ id }) => id === conversation?.workItemId)
  const scope = project ? { projectId: project.id, workItemId: workItem?.id ?? null } : undefined
  return [
    ...(conversation?.workItemId
      ? [
          {
            id: 'implementation-plans',
            title: 'Implementation plans',
            content: <ImplementationPlans conversation={conversation} />
          }
        ]
      : []),
    {
      id: 'changes',
      title: 'Changes',
      content: (
        <ConversationChanges
          conversation={conversation}
          scope={scope}
          hasBase={!!workItem?.workspace}
        />
      )
    },
    {
      id: 'files',
      title: 'Files',
      content: <ConversationFiles conversation={conversation} scope={scope} />
    },
    {
      id: 'task',
      title: 'Task context',
      content: (
        <ConversationTaskContext
          conversation={conversation}
          project={project}
          workItem={workItem}
          onOpenWorkItem={onOpenWorkItem}
        />
      )
    },
    ...conversationToolSections({ scope, conversation, runs })
  ]
}

export function workspaceSupportingSections(
  context: WorkspaceSupportingContext
): SupportingPanelSection[] {
  const { tab, projects, conversations, workItems, runs, onOpenWorkItem } = context
  if (tab?.content.kind === 'conversation') return conversationSections(context)
  if (tab?.content.kind === 'workItem') {
    const workItemId = tab.content.entityId
    const item = workItems.find(({ id }) => id === workItemId)
    return item
      ? [
          {
            id: 'pull-request',
            title: 'GitHub Pull Request',
            content: (
              <GitHubPullRequestPanel scope={{ projectId: item.projectId, workItemId: item.id }} />
            )
          }
        ]
      : []
  }
  if (tab?.content.kind !== 'project') return []
  const projectId = tab.content.entityId
  const project = projects.find(({ id }) => id === projectId)
  if (!project) return []
  const items = workItems.filter((item) => item.projectId === projectId)
  const chats = conversations.filter((item) => item.projectId === projectId)
  return [
    {
      id: 'overview',
      title: 'Overview',
      content: (
        <KanbanOverview
          project={project}
          workItems={items}
          conversations={chats}
          agentRuns={runs}
        />
      )
    },
    {
      id: 'attention',
      title: 'Attention',
      content: (
        <KanbanAttention workItems={items} conversations={chats} onOpenWorkItem={onOpenWorkItem} />
      )
    }
  ]
}
