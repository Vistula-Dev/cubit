import type { ConversationSummary } from '../../../../../shared/conversations.ts'
import type { Idea } from '../../../../../shared/ideas/ideas.ts'
import type { Project } from '../../../../../shared/projects.ts'
import type { SearchFragment } from '../../../../../shared/search.ts'
import type { WorkItem } from '../../../models/WorkItem.ts'
import type { RecentItemEntry } from './useRecentItems.ts'

export type SearchModeId = 'records'
export type SearchRecordKind = 'Project' | 'Work Item' | 'Idea' | 'Conversation'
export type SearchScope = 'All' | 'Project' | 'Work Item' | 'Conversation'

export interface SearchResultItem {
  key: string
  id: string
  name: string
  kind: SearchRecordKind
  snippet?: SearchFragment[]
  earlierAttempt?: boolean
  open: (permanent?: boolean) => void
}

export interface SearchKeyHint {
  keys: string
  label: string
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

export interface SearchModeInput {
  opened: boolean
  query: string
  requestVersion: number
  scope: SearchScope
  fuzzy: boolean
  projects: Project[]
  workItems: WorkItem[]
  ideas: Idea[]
  conversations: ConversationSummary[]
  recentItems: readonly RecentItemEntry[]
  onOpenProject: (item: Project, permanent?: boolean) => void
  onOpenWorkItem: (item: WorkItem, permanent?: boolean) => void
  onOpenIdea: (item: Idea, permanent?: boolean) => void
  onOpenConversation: (item: ConversationSummary, permanent?: boolean) => void
}

export interface SearchModeMetadata {
  id: SearchModeId
  inputLabel: string
  placeholder: string
  hint: readonly SearchKeyHint[]
  emptyText: string
  showScopeSelector: boolean
  showFuzzyToggle: boolean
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

export function resolveSelectedKey(
  results: readonly { key: string }[],
  selectedKey: string | null
): string | null {
  if (selectedKey && results.some((item) => item.key === selectedKey)) return selectedKey
  return results[0]?.key ?? null
}

export function searchOptionId(key: string): string {
  return `search-option-${encodeURIComponent(key)}`
}

export function stepSelectedKey(
  results: readonly { key: string }[],
  currentKey: string | null,
  delta: -1 | 1
): string | null {
  if (!results.length) return null
  const index = results.findIndex((item) => item.key === currentKey)
  if (index < 0) return delta > 0 ? results[0].key : results[results.length - 1].key
  const next = Math.max(0, Math.min(results.length - 1, index + delta))
  return results[next].key
}
