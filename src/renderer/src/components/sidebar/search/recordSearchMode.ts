import { collectSearchResults, matchSearchContent } from '../../../../../shared/search.ts'
import type { ConversationSummary } from '../../../../../shared/conversations.ts'
import type { Idea } from '../../../../../shared/ideas/ideas.ts'
import type { Project } from '../../../../../shared/projects.ts'
import type { WorkItem } from '../../../models/WorkItem.ts'
import type {
  SearchModeDefinition,
  SearchModeInput,
  SearchModeOutput,
  SearchRecordSource,
  SearchResultItem,
  SearchScope
} from './searchModes.ts'
import type { RecentItemKind } from './useRecentItems.ts'
import { useConversationMatches, type ConversationMatches } from './useConversationMatches.ts'

interface RecordSearchCandidate extends SearchResultItem {
  kind: RecentItemKind
  contents: string[]
}

export type BuildRecordSearchParams = Omit<SearchModeInput, 'opened' | 'requestVersion'> & {
  conversationMatches: ConversationMatches
}

function scopeIncludes(scope: SearchScope, kind: RecentItemKind): boolean {
  return scope === 'All' || scope === kind
}

function projectResult(item: Project, source: SearchRecordSource): SearchResultItem {
  return {
    key: `Project:${item.id}`,
    id: item.id,
    name: item.name,
    iconKind: 'Project',
    iconLabel: 'Project',
    open: (permanent?: boolean) => source.onOpenProject(item, permanent)
  }
}

function workItemResult(item: WorkItem, source: SearchRecordSource): SearchResultItem {
  return {
    key: `Work Item:${item.id}`,
    id: item.id,
    name: item.name,
    iconKind: 'Work Item',
    iconLabel: 'Work Item',
    open: (permanent?: boolean) => source.onOpenWorkItem(item, permanent)
  }
}

function ideaResult(item: Idea, source: SearchRecordSource): SearchResultItem {
  return {
    key: `Idea:${item.id}`,
    id: item.id,
    name: item.title,
    iconKind: 'Idea',
    iconLabel: 'Idea',
    open: (permanent?: boolean) => source.onOpenIdea(item, permanent)
  }
}

function conversationResult(
  item: ConversationSummary,
  source: SearchRecordSource
): SearchResultItem {
  return {
    key: `Conversation:${item.id}`,
    id: item.id,
    name: item.title,
    iconKind: 'Conversation',
    iconLabel: 'Conversation',
    archived: Boolean(item.archivedAt),
    open: (permanent?: boolean) => source.onOpenConversation(item, permanent)
  }
}

function buildRecentResults(params: BuildRecordSearchParams): {
  results: SearchResultItem[]
  sectionLabel?: string
  truncated: boolean
} {
  const projects = new Map(params.projects.map((item) => [item.id, item]))
  const workItems = new Map(params.workItems.map((item) => [item.id, item]))
  const ideas = new Map(params.ideas.map((item) => [item.id, item]))
  const conversations = new Map(params.conversations.map((item) => [item.id, item]))
  const results: SearchResultItem[] = []
  for (const entry of params.recentItems) {
    if (!scopeIncludes(params.scope, entry.kind)) continue
    if (entry.kind === 'Project') {
      const item = projects.get(entry.id)
      if (item) results.push(projectResult(item, params))
    } else if (entry.kind === 'Work Item') {
      const item = workItems.get(entry.id)
      if (item) results.push(workItemResult(item, params))
    } else if (entry.kind === 'Idea') {
      const item = ideas.get(entry.id)
      if (item) results.push(ideaResult(item, params))
    } else if (entry.kind === 'Conversation') {
      const item = conversations.get(entry.id)
      if (item) results.push(conversationResult(item, params))
    }
  }
  return {
    results,
    sectionLabel: results.length ? 'Recent' : undefined,
    truncated: false
  }
}

export function buildRecordSearchResults(params: BuildRecordSearchParams): {
  results: SearchResultItem[]
  sectionLabel?: string
  truncated: boolean
} {
  if (!params.query.trim()) return buildRecentResults(params)
  // Each kind has its own limit, so many Work Items cannot hide a matching Conversation.
  const candidates: RecordSearchCandidate[][] = [
    params.projects.map((item) => ({
      ...projectResult(item, params),
      kind: 'Project',
      contents: [item.description]
    })),
    params.workItems.map((item) => ({
      ...workItemResult(item, params),
      kind: 'Work Item',
      contents: [item.description]
    })),
    params.conversations.map((item) => ({
      ...conversationResult(item, params),
      kind: 'Conversation',
      contents: []
    }))
  ]
  const collected = candidates.map((items) =>
    collectSearchResults(items, ({ kind, contents, ...candidate }): SearchResultItem | null => {
      if (!scopeIncludes(params.scope, kind)) return null
      const localMatch = matchSearchContent(candidate.name, contents, params.query, params.fuzzy)
      if (localMatch) return { ...candidate, ...localMatch }
      if (kind === 'Conversation') {
        const messageMatch = params.conversationMatches.get(candidate.id)
        if (messageMatch) {
          return {
            ...candidate,
            snippet: messageMatch.snippet,
            badge: messageMatch.earlierAttempt ? 'Earlier attempt' : undefined
          }
        }
      }
      return null
    })
  )
  return {
    results: collected.flatMap(({ results }) => results),
    truncated: collected.some(({ truncated }) => truncated)
  }
}

export function useRecordSearchMode(input: SearchModeInput): SearchModeOutput {
  const searchConversations =
    input.opened && (input.scope === 'All' || input.scope === 'Conversation')
  const { matches, pending, error } = useConversationMatches(
    input.query,
    input.fuzzy,
    searchConversations,
    input.requestVersion
  )
  const { results, sectionLabel, truncated } = input.opened
    ? buildRecordSearchResults({ ...input, conversationMatches: matches })
    : { results: [], sectionLabel: undefined, truncated: false }
  const hasQuery = Boolean(input.query.trim())
  return {
    results,
    sectionLabel,
    truncated,
    pending,
    pendingText: 'Searching conversations…',
    error,
    empty: input.opened && hasQuery && !pending && !error && results.length === 0,
    emptyText: recordSearchMode.emptyText
  }
}

export const recordSearchMode: SearchModeDefinition = {
  id: 'records',
  inputLabel: 'Search projects, work items, and conversations',
  placeholder: 'Search projects, work items, and conversations',
  emptyText: 'No results',
  showScopeSelector: true,
  showFuzzyToggle: true,
  hint: [
    { keys: '↑↓', label: 'Select' },
    { keys: 'Enter', label: 'Open' },
    { keys: 'Space', label: 'Preview focused result' },
    { keys: 'Esc', label: 'Close' }
  ],
  useResults: useRecordSearchMode
}
