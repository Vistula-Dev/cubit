import type { ActiveWork } from '../../../../shared/activeWork.ts'
import type { AttentionEntry } from '../../../../shared/attention.ts'
import type { ConversationSummary } from '../../../../shared/conversations.ts'
import type { Idea } from '../../../../shared/ideas/ideas.ts'
import type { Project } from '../../../../shared/projects.ts'
import type { WorkItem } from '../../models/WorkItem.ts'
import type { TabLink } from '../inbox/inboxEntry.ts'

export type BriefingItemKind =
  'permission' | 'waiting' | 'failed' | 'due' | 'current' | 'working' | 'merged' | 'completed'

export interface BriefingItem {
  id: string
  kind: BriefingItemKind
  projectId: string | null
  title: string
  detail: string
  /** When it happened or began to wait. */
  since: string | null
  link: TabLink | null
  /** Marks an event of yesterday whose action is still open, and is linked under Today. */
  stillOpen?: true
}

export interface BriefingGroup {
  /** Null for work without a Project. */
  projectId: string | null
  name: string
  items: BriefingItem[]
}

export interface Briefing {
  yesterday: BriefingGroup[]
  today: BriefingGroup[]
}

export interface BriefingRecords {
  projects: Pick<Project, 'id' | 'name'>[]
  workItems: WorkItem[]
  ideas: Pick<Idea, 'id' | 'title' | 'conversationIds'>[]
  conversations: ConversationSummary[]
  attention: AttentionEntry[]
  activeWork: ActiveWork[]
}

export function workItemTab(entityId: string): TabLink {
  return { kind: 'tab', content: { kind: 'workItem', entityId } }
}

export function conversationTab({ id, projectId }: ConversationSummary): TabLink {
  return { kind: 'tab', content: { kind: 'conversation', entityId: id, projectId } }
}
