import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import type { z } from 'zod'

export interface DraftText {
  saved: string
  edited: string
  html?: boolean
}

/** One changed field of a draft. Long fields carry both versions of their text. */
export interface DraftChange {
  label: string
  text?: DraftText
}

/** What a draft edits, for asking whether to keep it. */
export interface DraftDescription {
  /** Identifies the edited record, whichever view holds the draft. */
  id: string
  /** Empty for a draft that is known by the title of its tab. */
  name: string
  /** Every view of the record edits this one draft, which the main process owns. */
  shared?: boolean
  type:
    | 'Work Item'
    | 'Project'
    | 'Specification'
    | 'Task breakdown'
    | 'New Work Item'
    | 'Tracker change'
    | 'Unsent message'
    | 'Message being sent'
  project?: string
  changes: DraftChange[]
  /** What discarding does, when it does not simply restore the changed fields. */
  discardNote?: string
}

/** A part of a draft that closing its view now would lose. */
export interface UnkeptPart {
  id: string
  name: string
  /** Why it is not stored, as a sentence that names it. */
  issue: string
  /** Absent while waiting is enough. */
  retry?: () => void
  remove: () => void
}

export interface UnkeptParts {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => UnkeptPart[]
}

export interface TabGuard {
  dirty: boolean
  /**
   * Present on a draft that closing keeps without a question, unless it lists parts that cannot be
   * kept yet.
   */
  unkept?: UnkeptParts
  /** Runs only when Cubit asks about the draft. */
  describe: () => DraftDescription
  /** The external service that saving updates. */
  uploadTo?: string
  /** Whether saving creates a record instead of changing one. */
  creates?: boolean
  transferError?: string
  save?: () => Promise<string | null>
  /** Why the draft is not complete enough to save, without showing it in the form. */
  saveIssue?: () => string | null
  /** Prepares the draft to outlive its view, or says why it cannot. Absent if it never can. */
  keep?: () => string | null | Promise<string | null>
  discard: () => void | Promise<string | null>
}

export interface TabControls {
  active: boolean
  focused: boolean
  getDraft: () => string
  queueDraft: (read: () => string) => void
  setDraft: (html: string) => void
  queueValue: (key: string, value: unknown) => void
  getValue: (key: string) => unknown
  getLatestValue: (key: string) => unknown
  subscribeValues: (listener: () => void) => () => void
  values: Record<string, unknown>
  setValue: (key: string, value: unknown | ((current: unknown) => unknown)) => void
  registerGuard: (key: string, guard: TabGuard) => () => void
}

export const TabContext = createContext<TabControls | null>(null)

export function useTabActive(): boolean {
  return useContext(TabContext)?.active ?? true
}

/** State kept with the tab across restarts. Restored values that do not match the schema reset. */
export function useTabValue<T>(
  key: string,
  schema: z.ZodType<T>,
  fallback: T
): [T, (value: T | ((current: T) => T)) => void] {
  const context = useContext(TabContext)
  const [local, setLocal] = useState(fallback)
  const subscribe = context?.subscribeValues ?? (() => () => {})
  const getSnapshot = useCallback(() => context?.getValue(key), [context, key])
  const stored = useSyncExternalStore(subscribe, getSnapshot)
  const valid = useMemo(() => schema.safeParse(stored).success, [schema, stored])
  // The stored object itself is returned so that callers can compare drafts by identity.
  const value = !context ? local : valid ? (stored as T) : fallback
  const setContextValue = context?.setValue
  const setValue = useCallback(
    (next: T | ((current: T) => T)): void => {
      if (!setContextValue) return setLocal(next)
      setContextValue(key, (current: unknown) =>
        typeof next === 'function'
          ? (next as (current: T) => T)(
              schema.safeParse(current).success ? (current as T) : fallback
            )
          : next
      )
    },
    [setContextValue, schema, fallback, key]
  )
  return [value, setValue]
}

/** Local form state, mirrored to its tab after typing settles. */
export function useTabDraft<T>(
  key: string,
  schema: z.ZodType<T>,
  fallback: T
): [T, (value: T | ((current: T) => T)) => void] {
  const context = useContext(TabContext)
  const subscribe = context?.subscribeValues ?? (() => () => {})
  const getSnapshot = useCallback(() => context?.getValue(key), [context, key])
  const stored = useSyncExternalStore(subscribe, getSnapshot)
  const initial = schema.safeParse(stored).success ? (stored as T) : fallback
  const [local, setLocal] = useState(initial)
  const latest = useRef(local)
  const pending = useRef(false)
  const currentKey = useRef(key)
  useEffect(() => {
    if (!context) return
    if (currentKey.current !== key) {
      currentKey.current = key
      pending.current = false
    }
    const value = schema.safeParse(stored).success ? (stored as T) : fallback
    if (pending.current && !Object.is(value, latest.current)) return
    pending.current = false
    latest.current = value
    setLocal(value)
  }, [context, key, schema, stored, fallback])
  const queueValue = context?.queueValue
  const setValue = useCallback(
    (next: T | ((current: T) => T)): void => {
      const value = typeof next === 'function' ? (next as (current: T) => T)(latest.current) : next
      latest.current = value
      pending.current = !!queueValue && !Object.is(value, stored)
      setLocal(value)
      queueValue?.(key, value)
    },
    [key, queueValue, stored]
  )
  return [local, setValue]
}

export function useTabGuard(key: string, guard: TabGuard): void {
  const context = useContext(TabContext)
  useEffect(() => context?.registerGuard(key, guard), [context, key, guard])
}
