import { useEffect, useState } from 'react'
import type { z } from 'zod'

function saved<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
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
  fallback: T
): [T, (value: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => saved(key, schema, fallback))
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue]
}
