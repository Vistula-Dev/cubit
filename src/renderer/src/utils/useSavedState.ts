import { useEffect, useState } from 'react'

function saved<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : (JSON.parse(value) as T)
  } catch {
    return fallback
  }
}

export function useSavedState<T>(
  key: string,
  fallback: T
): [T, (value: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => saved(key, fallback))
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue]
}
