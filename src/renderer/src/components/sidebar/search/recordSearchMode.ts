import { collectSearchResults, matchSearchContent } from '../../../../../shared/search.ts'
import {
  type SearchModeInput,
  type SearchModeMetadata,
  type SearchModeOutput,
  type SearchResultItem,
  type SearchScope
} from './searchModes.ts'
import { useConversationMatches, type ConversationMatches } from './useConversationMatches.ts'

export const recordSearchMode: SearchModeMetadata = {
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
  ]
}

interface RecordSearchCandidate extends SearchResultItem {
  contents: string[]
}

export type BuildRecordSearchParams = Omit<SearchModeInput, 'opened' | 'requestVersion'> & {
  conversationMatches: ConversationMatches
}

function scopeIncludes(scope: SearchScope, kind: SearchResultItem['kind']): boolean {
  return scope === 'All' || scope === kind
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
      if (!item) continue
      results.push({
        key: `Project:${item.id}`,
        id: item.id,
        name: item.name,
        kind: 'Project',
        open: (permanent?: boolean) => params.onOpenProject(item, permanent)
      })
    } else if (entry.kind === 'Work Item') {
      const item = workItems.get(entry.id)
      if (!item) continue
      results.push({
        key: `Work Item:${item.id}`,
        id: item.id,
        name: item.name,
        kind: 'Work Item',
        open: (permanent?: boolean) => params.onOpenWorkItem(item, permanent)
      })
    } else if (entry.kind === 'Idea') {
      const item = ideas.get(entry.id)
      if (!item) continue
      results.push({
        key: `Idea:${item.id}`,
        id: item.id,
        name: item.title,
        kind: 'Idea',
        open: (permanent?: boolean) => params.onOpenIdea(item, permanent)
      })
    } else if (entry.kind === 'Conversation') {
      const item = conversations.get(entry.id)
      if (!item) continue
      results.push({
        key: `Conversation:${item.id}`,
        id: item.id,
        name: item.title,
        kind: 'Conversation',
        open: (permanent?: boolean) => params.onOpenConversation(item, permanent)
      })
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
      key: `Project:${item.id}`,
      id: item.id,
      name: item.name,
      kind: 'Project',
      contents: [item.description],
      open: (permanent?: boolean) => params.onOpenProject(item, permanent)
    })),
    params.workItems.map((item) => ({
      key: `Work Item:${item.id}`,
      id: item.id,
      name: item.name,
      kind: 'Work Item',
      contents: [item.description],
      open: (permanent?: boolean) => params.onOpenWorkItem(item, permanent)
    })),
    params.conversations.map((item) => ({
      key: `Conversation:${item.id}`,
      id: item.id,
      name: item.title,
      kind: 'Conversation',
      contents: [],
      open: (permanent?: boolean) => params.onOpenConversation(item, permanent)
    }))
  ]
  const collected = candidates.map((items) =>
    collectSearchResults(items, ({ contents, ...candidate }): SearchResultItem | null => {
      if (!scopeIncludes(params.scope, candidate.kind)) return null
      const localMatch = matchSearchContent(candidate.name, contents, params.query, params.fuzzy)
      if (localMatch) return { ...candidate, ...localMatch }
      if (candidate.kind === 'Conversation') {
        const messageMatch = params.conversationMatches.get(candidate.id)
        if (messageMatch) return { ...candidate, ...messageMatch }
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
