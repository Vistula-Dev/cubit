import type { WorkbenchTab } from '../models/workbenchTabs'
import type { RegisterIdeaSections, Workbench } from './useWorkbench'

export interface WorkbenchTabContentProps {
  tab: WorkbenchTab
  workbench: Workbench
  inner: boolean
  onIdeaSections: RegisterIdeaSections
}

export function sameWorkbenchTabContent(
  previous: WorkbenchTabContentProps,
  next: WorkbenchTabContentProps
): boolean {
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
  const sameSelection = <T>(a: T[], b: T[], select: (item: T) => boolean): boolean => {
    if (a === b) return true
    const left = a.filter(select)
    const right = b.filter(select)
    return left.length === right.length && left.every((item, index) => item === right[index])
  }
  switch (content.kind) {
    case 'inbox':
      return true
    case 'dailyBriefing':
      return (
        before.projects.projects === after.projects.projects &&
        before.projects.workItems === after.projects.workItems &&
        before.ideas.ideas === after.ideas.ideas &&
        before.conversations.conversations === after.conversations.conversations
      )
    case 'ideas':
      return (
        before.ideas.ideas === after.ideas.ideas &&
        before.ideas.error === after.ideas.error &&
        before.ideas.request === after.ideas.request &&
        before.projects.projects === after.projects.projects
      )
    case 'idea':
      return (
        sameRecord(before.ideas.ideas, after.ideas.ideas, content.entityId) &&
        before.ideas.error === after.ideas.error &&
        before.ideas.request === after.ideas.request &&
        before.projects.projects === after.projects.projects &&
        before.projects.workItems === after.projects.workItems
      )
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
}
