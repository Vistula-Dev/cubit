import type { ConversationSummary } from '../../../../../shared/conversations.ts'
import type { Idea } from '../../../../../shared/ideas/ideas.ts'
import type { Project } from '../../../../../shared/projects.ts'
import type { SearchFragment } from '../../../../../shared/search.ts'
import type { WorkItem } from '../../../models/WorkItem.ts'
import type { RecentItemEntry, RecentItemKind } from './useRecentItems.ts'

export type SearchModeId = 'records'
export type SearchScope = 'All' | 'Project' | 'Work Item' | 'Conversation'
export type SearchResultIconKind = RecentItemKind

export interface SearchResultItem {
  key: string
  id: string
  name: string
  iconKind: SearchResultIconKind
  iconLabel: string
  snippet?: SearchFragment[]
  archived?: boolean
  badge?: string
  open: (permanent?: boolean) => void
}

export interface SearchKeyHint {
  keys: string
  label: string
}

export interface SearchRecordSource {
  projects: Project[]
  workItems: WorkItem[]
  ideas: Idea[]
  conversations: ConversationSummary[]
  onOpenProject: (item: Project, permanent?: boolean) => void
  onOpenWorkItem: (item: WorkItem, permanent?: boolean) => void
  onOpenIdea: (item: Idea, permanent?: boolean) => void
  onOpenConversation: (item: ConversationSummary, permanent?: boolean) => void
}

export interface SearchModeOutput {
  results: SearchResultItem[]
  sectionLabel?: string
  truncated: boolean
  pending: boolean
  pendingText?: string
  error: string | null
  empty: boolean
  emptyText: string
}

export interface SearchModeInput extends SearchRecordSource {
  opened: boolean
  query: string
  requestVersion: number
  scope: SearchScope
  fuzzy: boolean
  recentItems: readonly RecentItemEntry[]
}

export interface SearchModeDefinition {
  id: SearchModeId
  inputLabel: string
  placeholder: string
  hint: readonly SearchKeyHint[]
  emptyText: string
  showScopeSelector: boolean
  showFuzzyToggle: boolean
  useResults: (input: SearchModeInput) => SearchModeOutput
}

type SearchOpener = (mode: SearchModeId) => void

let activeOpener: SearchOpener | null = null

/** Registers the Search dialog opener for the current window. */
export function registerSearchOpener(opener: SearchOpener): () => void {
  activeOpener = opener
  return () => {
    if (activeOpener === opener) activeOpener = null
  }
}

/** Opens the Search dialog in the given mode. */
export function openSearch(mode: SearchModeId = 'records'): void {
  activeOpener?.(mode)
}
