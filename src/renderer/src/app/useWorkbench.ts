import { useCallback, useEffect, useState } from 'react'
import type { ConversationSummary } from '../../../shared/conversations'
import type { Project } from '../../../shared/projects'
import {
  activeTabId,
  pruneWorkbench,
  workbenchGroups,
  type WorkbenchTab
} from '../models/workbenchTabs'
import {
  conversationPurposeColor,
  workItemConversationPurpose
} from '../models/conversationPurpose'
import type { WorkItem } from '../models/WorkItem'
import { useIdeas, type IdeaState } from '../components/ideas/useIdeas'
import type { SupportingPanelSection } from '../components/workbench/supportingPanelContext'
import {
  useConversations,
  type ConversationsState
} from '../components/conversations/useConversations'
import { useProjects, type ProjectsState } from '../components/projects/useProjects'
import { useArrivingViews } from '../components/workbench/useArrivingViews'
import { useWorkbenchTabs, type WorkbenchTabs } from '../components/workbench/useWorkbenchTabs'

/** Everything the open tabs show or act on. */
export interface Workbench {
  projects: ProjectsState
  ideas: IdeaState
  conversations: ConversationsState
  tabs: WorkbenchTabs
  ready: boolean
  /** Changes when another window sends newer views, which the editors then show afresh. */
  viewsRevision: number
}

export interface ActiveContext {
  tab?: WorkbenchTab
  viewId?: string
  project?: Project
  workItem?: WorkItem
}

function tabExists(
  { content }: WorkbenchTab,
  projects: Project[],
  workItems: WorkItem[],
  conversations: ConversationSummary[]
): boolean {
  switch (content.kind) {
    case 'supporting':
      return false
    case 'inbox':
    case 'dailyBriefing':
    case 'ideas':
    case 'idea':
      return true
    case 'project':
    case 'projectEditor':
      return projects.some(({ id }) => id === content.entityId)
    case 'workItem':
      return workItems.some(({ id }) => id === content.entityId)
    case 'conversation':
      return (
        (content.projectId === null || projects.some(({ id }) => id === content.projectId)) &&
        (!content.entityId || conversations.some(({ id }) => id === content.entityId))
      )
  }
}

export function useWorkbench(): Workbench {
  const projects = useProjects()
  const ideas = useIdeas()
  const conversations = useConversations(projects)
  const tabs = useWorkbenchTabs()
  const ready = projects.loaded && ideas.loaded && conversations.loaded && tabs.loaded
  const { setSession } = tabs
  const { projects: savedProjects, workItems } = projects
  const { conversations: savedConversations } = conversations
  useEffect(() => {
    if (!ready) return
    setSession((current) => {
      const valid = current.tabs.filter((tab) =>
        tabExists(tab, savedProjects, workItems, savedConversations)
      )
      if (valid.length === current.tabs.length) return current
      return pruneWorkbench({ ...current, tabs: valid })
    })
  }, [ready, savedProjects, workItems, savedConversations, setSession])
  const viewsRevision = useArrivingViews(ready, tabs)
  return { projects, ideas, conversations, tabs, ready, viewsRevision }
}

/** The Project and Work Item that a tab belongs to. */
function tabContext(
  { content }: WorkbenchTab,
  { projects, conversations }: Workbench
): Pick<ActiveContext, 'project' | 'workItem'> {
  const conversation =
    content.kind === 'conversation'
      ? conversations.conversations.find(({ id }) => id === content.entityId)
      : undefined
  const workItemId = content.kind === 'workItem' ? content.entityId : conversation?.workItemId
  const workItem = projects.workItems.find(({ id }) => id === workItemId)
  const projectId =
    content.kind === 'project' || content.kind === 'projectEditor'
      ? content.entityId
      : content.kind === 'conversation'
        ? content.projectId
        : workItem?.projectId
  return { workItem, project: projects.projects.find(({ id }) => id === projectId) }
}

/** The Project and Work Item that the focused tab belongs to. */
export function activeContext(workbench: Workbench): ActiveContext {
  const { session } = workbench.tabs
  const tab = session.tabs.find(({ id }) => id === activeTabId(session))
  if (!tab) return {}
  return {
    tab,
    viewId: tab.innerView && session.innerFocusedId === tab.id ? `${tab.id}:inner` : tab.id,
    ...tabContext(tab, workbench)
  }
}

/** The Projects that any open tab belongs to, each once. A visible Daily briefing shows all. */
export function openProjectIds(workbench: Workbench): string[] {
  const { tabs, layout } = workbench.tabs.session
  const visible = new Set(workbenchGroups(layout).map(({ activeId }) => activeId))
  if (tabs.some(({ id, content }) => content.kind === 'dailyBriefing' && visible.has(id)))
    return workbench.projects.projects.map(({ id }) => id)
  const ids = tabs.flatMap((tab) => tabContext(tab, workbench).project?.id ?? [])
  return [...new Set(ids)]
}

export function tabTitle({ content }: WorkbenchTab, workbench: Workbench): string {
  const { projects, workItems } = workbench.projects
  switch (content.kind) {
    case 'ideas':
      return 'Ideas'
    case 'idea':
      return workbench.ideas.ideas.find(({ id }) => id === content.entityId)?.title ?? 'Idea'
    case 'supporting':
      return 'Supporting panel'
    case 'inbox':
      return 'Inbox'
    case 'dailyBriefing':
      return 'Daily briefing'
    case 'projectEditor':
      return `Edit ${projects.find(({ id }) => id === content.entityId)?.name ?? 'Project'}`
    case 'project':
      return projects.find(({ id }) => id === content.entityId)?.name ?? 'Project'
    case 'workItem':
      return workItems.find(({ id }) => id === content.entityId)?.name ?? 'Work Item'
    case 'conversation':
      return content.entityId
        ? (workbench.conversations.conversations.find(({ id }) => id === content.entityId)?.title ??
            'Conversation')
        : `New conversation · ${projects.find(({ id }) => id === content.projectId)?.name ?? 'Project'}`
  }
}

export function tabIconColor({ content }: WorkbenchTab, workbench: Workbench): string | undefined {
  if (content.kind !== 'conversation' || !content.entityId) return undefined
  const conversation = workbench.conversations.conversations.find(
    ({ id }) => id === content.entityId
  )
  const purpose = conversation && workItemConversationPurpose(conversation)
  return purpose ? conversationPurposeColor(purpose) : undefined
}

export type RegisterIdeaSections = (
  viewId: string,
  sections: SupportingPanelSection[] | null
) => void

/** Supporting sections that each open Idea view provides for the side panel. */
export function useIdeaSections(): [
  Record<string, SupportingPanelSection[]>,
  RegisterIdeaSections
] {
  const [sections, setSections] = useState<Record<string, SupportingPanelSection[]>>({})
  const register = useCallback<RegisterIdeaSections>((viewId, provided) => {
    setSections((current) => {
      const next = { ...current }
      if (provided) next[viewId] = provided
      else delete next[viewId]
      return next
    })
  }, [])
  return [sections, register]
}
