import { createContext, useCallback, useContext, useEffect, useState } from 'react'

export interface TabGuard {
  dirty: boolean
  saveLabel?: 'Upload'
  transferError?: string
  save?: () => Promise<string | null>
  discard: () => void
}

export interface TabControls {
  active: boolean
  focused: boolean
  getDraft: () => string
  setDraft: (html: string) => void
  values: Record<string, unknown>
  setValue: (key: string, value: unknown | ((current: unknown) => unknown)) => void
  registerGuard: (key: string, guard: TabGuard) => () => void
}

export const TabContext = createContext<TabControls | null>(null)

export function useTabActive(): boolean {
  return useContext(TabContext)?.active ?? true
}

export function useTabValue<T>(
  key: string,
  fallback: T
): [T, (value: T | ((current: T) => T)) => void] {
  const context = useContext(TabContext)
  const [local, setLocal] = useState(fallback)
  const value =
    context && key in context.values ? (context.values[key] as T) : context ? fallback : local
  const setContextValue = context?.setValue
  const setValue = useCallback(
    (next: T | ((current: T) => T)): void => {
      if (!setContextValue) {
        setLocal(next)
        return
      }
      setContextValue(key, (current: unknown) =>
        typeof next === 'function'
          ? (next as (current: T) => T)((current === undefined ? fallback : current) as T)
          : next
      )
    },
    [setContextValue, fallback, key]
  )
  return [value, setValue]
}

export function useTabGuard(key: string, guard: TabGuard): void {
  const context = useContext(TabContext)
  useEffect(() => context?.registerGuard(key, guard), [context, key, guard])
}
