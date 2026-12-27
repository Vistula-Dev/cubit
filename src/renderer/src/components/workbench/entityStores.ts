import type { Project } from '../../../../shared/projects'
import type { Idea } from '../../../../shared/ideas/ideas'
import type { ConversationSummary } from '../../../../shared/conversations'
import type { WorkItem } from '../../models/WorkItem'
import { EntityStore } from './entityStore'

export const projectStore = new EntityStore<Project>()
export const workItemStore = new EntityStore<WorkItem>()
export const ideaStore = new EntityStore<Idea>()
export const conversationStore = new EntityStore<ConversationSummary>()
