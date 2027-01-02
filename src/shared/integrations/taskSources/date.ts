import { localDay } from '../../localDay.ts'

export function taskDate(value: string | number | null | undefined): string {
  if (value == null) return ''
  const date = new Date(Number(value))
  return Number.isFinite(date.getTime()) ? localDay(date) : ''
}
