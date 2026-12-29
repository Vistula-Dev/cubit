import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { z } from 'zod'

export interface SavedStateOptions {
  /** Keep the value synchronized across windows and merge updates against the latest stored copy. */
  sync?: boolean
}

const listeners = new Map<string, Set<() => void>>()

function subscribeKey(key: string, listener: () => void): () => void {
  let set = listeners.get(key)
  if (!set) {
    set = new Set()
    listeners.set(key, set)
  }
  set.add(listener)
  return () => {
    set.delete(listener)
    if (!set.size) listeners.delete(key)
  }
}

function notifyKey(key: string): void {
  for (const listener of listeners.get(key) ?? []) listener()
}

function readSaved<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  try {
    return schema.catch(fallback).parse(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return fallback
  }
}

/** Interface state kept between sessions. Stored values that no longer match the schema reset. */
export function useSavedState<T>(
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
  options?: SavedStateOptions
): [T, (value: T | ((current: T) => T)) => void] {
  const sync = options?.sync ?? false
  const [value, setValue] = useState<T>(() => readSaved(key, schema, fallback))
  const valueRef = useRef(value)
  const config = useRef({ key, schema, fallback, sync })
  useLayoutEffect(() => {
    valueRef.current = value
    config.current = { key, schema, fallback, sync }
  }, [value, key, schema, fallback, sync])

  useEffect(() => {
    const refresh = (): void => {
      const { key: currentKey, schema: currentSchema, fallback: currentFallback } = config.current
      const next = readSaved(currentKey, currentSchema, currentFallback)
      valueRef.current = next
      setValue((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next))
    }
    refresh()
    if (!sync) return undefined
    const unsubscribe = subscribeKey(key, refresh)
    const onStorage = (event: StorageEvent): void => {
      if (event.storageArea !== localStorage) return
      if (event.key !== null && event.key !== key) return
      refresh()
    }
    window.addEventListener('storage', onStorage)
    return () => {
      unsubscribe()
      window.removeEventListener('storage', onStorage)
    }
  }, [key, sync])

  const update = useCallback((next: T | ((current: T) => T)): void => {
    const {
      key: currentKey,
      schema: currentSchema,
      fallback: currentFallback,
      sync: currentSync
    } = config.current
    const base = currentSync
      ? readSaved(currentKey, currentSchema, currentFallback)
      : valueRef.current
    const resolved = typeof next === 'function' ? (next as (current: T) => T)(base) : next
    const serialized = JSON.stringify(resolved)
    valueRef.current = resolved
    if (localStorage.getItem(currentKey) !== serialized) {
      localStorage.setItem(currentKey, serialized)
    }
    setValue((previous) => (JSON.stringify(previous) === serialized ? previous : resolved))
    if (currentSync) notifyKey(currentKey)
  }, [])

  return [value, update]
}
