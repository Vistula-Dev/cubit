import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import type { TabContent } from '../../../models/workbenchTabs.ts'

export const recentItemKinds = ['Project', 'Work Item', 'Idea', 'Conversation'] as const
export const recentItemKindSchema = z.enum(recentItemKinds)
export type RecentItemKind = z.infer<typeof recentItemKindSchema>

export interface RecentItemEntry {
  kind: RecentItemKind
  id: string
}

const recentItemsKey = 'search-recent-items'
const recentItemsLimit = 50
const recentItemSchema = z.object({
  kind: recentItemKindSchema,
  id: z.string().min(1)
})

export function recentItemFromTabContent(content: TabContent): RecentItemEntry | null {
  switch (content.kind) {
    case 'project':
      return { kind: 'Project', id: content.entityId }
    case 'workItem':
      return { kind: 'Work Item', id: content.entityId }
    case 'idea':
      return { kind: 'Idea', id: content.entityId }
    case 'conversation':
      return content.entityId ? { kind: 'Conversation', id: content.entityId } : null
    default:
      return null
  }
}

export function addRecentItem(
  entries: readonly RecentItemEntry[],
  entry: RecentItemEntry,
  limit = recentItemsLimit
): RecentItemEntry[] {
  return [
    entry,
    ...entries.filter((item) => !(item.kind === entry.kind && item.id === entry.id))
  ].slice(0, limit)
}

export function parseRecentItems(raw: string | null, limit = recentItemsLimit): RecentItemEntry[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: RecentItemEntry[] = []
    for (const item of parsed) {
      const checked = recentItemSchema.safeParse(item)
      if (!checked.success) continue
      const key = `${checked.data.kind}:${checked.data.id}`
      if (seen.has(key)) continue
      seen.add(key)
      result.push(checked.data)
      if (result.length >= limit) break
    }
    return result
  } catch {
    return []
  }
}

let cachedRaw: string | null | undefined
let cachedEntries: RecentItemEntry[] = []
const listeners = new Set<() => void>()

function readStorageRaw(): string | null {
  if (typeof localStorage === 'undefined') return null
  try {
    return localStorage.getItem(recentItemsKey)
  } catch {
    return null
  }
}

function getSnapshot(): readonly RecentItemEntry[] {
  const raw = readStorageRaw()
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedEntries = parseRecentItems(raw)
  }
  return cachedEntries
}

function notify(): void {
  for (const listener of listeners) listener()
}

function onStorage(event: StorageEvent): void {
  if (event.key === null || event.key === recentItemsKey) notify()
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}

/** Records a recently opened Project, Work Item, Idea, or Conversation for empty-query Search. */
export function recordRecentTabContent(content: TabContent): void {
  const entry = recentItemFromTabContent(content)
  if (!entry) return
  const next = addRecentItem(getSnapshot(), entry)
  const serialized = JSON.stringify(next)
  cachedRaw = serialized
  cachedEntries = next
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(recentItemsKey, serialized)
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  }
  notify()
}

export function useRecentItems(): readonly RecentItemEntry[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
