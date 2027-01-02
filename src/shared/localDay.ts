/** The calendar day of a moment in the current time zone, as YYYY-MM-DD. Later days sort higher. */
export function localDay(moment: Date | string): string {
  const date = new Date(moment)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, '0')}`
}

/** Noon of a local day. A clock change can skip or repeat midnight, but never noon. */
export function noonOf(day: string): Date {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date, 12)
}

/** The calendar day before, however many hours the days have. */
export function dayBefore(day: string): string {
  const date = noonOf(day)
  date.setDate(date.getDate() - 1)
  return localDay(date)
}
