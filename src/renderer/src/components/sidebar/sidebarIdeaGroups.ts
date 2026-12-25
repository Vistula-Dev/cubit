import type { Conversation } from '../../../../shared/conversations'
import type { Idea } from '../../../../shared/ideas/ideas'
import type { Project } from '../../../../shared/projects'

export interface SidebarIdeaEntry {
  idea: Idea
  project?: Pick<Project, 'id' | 'name'>
  updatedAt: string
}

export interface SidebarIdeaGroup {
  id: string
  name: string
  entries: SidebarIdeaEntry[]
}

export function sidebarIdeaEntries(
  ideas: Idea[],
  projects: Pick<Project, 'id' | 'name'>[],
  conversations: Pick<Conversation, 'id' | 'updatedAt'>[]
): SidebarIdeaEntry[] {
  const projectsById = new Map(projects.map((project) => [project.id, project]))
  const activity = new Map(conversations.map(({ id, updatedAt }) => [id, updatedAt]))
  return ideas
    .filter((idea) => !idea.archived)
    .map((idea) => ({
      idea,
      project: projectsById.get(idea.projectId ?? ''),
      updatedAt: idea.conversationIds.reduce((latest, id) => {
        const updatedAt = activity.get(id)
        return updatedAt && updatedAt > latest ? updatedAt : latest
      }, idea.updatedAt)
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.idea.id.localeCompare(b.idea.id))
}

export function sidebarIdeaGroups(entries: SidebarIdeaEntry[]): SidebarIdeaGroup[] {
  const groups = new Map<string, SidebarIdeaGroup>()
  for (const entry of entries) {
    const id = entry.project?.id ?? 'personal'
    const group = groups.get(id) ?? { id, name: entry.project?.name ?? 'Personal', entries: [] }
    group.entries.push(entry)
    groups.set(id, group)
  }
  return [...groups.values()].sort((a, b) =>
    a.id === 'personal'
      ? -1
      : b.id === 'personal'
        ? 1
        : a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
  )
}
