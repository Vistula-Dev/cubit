const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function localDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
}

export function formatMessageTimestamp(timestamp: string, now = new Date()): string {
  const date = new Date(timestamp)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const daysAgo = localDay(now) - localDay(date)
  if (daysAgo === 0) return time
  if (daysAgo === 1) return `yesterday at ${time}`
  if (daysAgo > 1 && daysAgo < 7) return `${weekdays[date.getDay()]} at ${time}`
  const calendarDate = `${date.getMonth() + 1}/${date.getDate()}`
  return `${calendarDate}${date.getFullYear() === now.getFullYear() ? '' : `/${date.getFullYear()}`} at ${time}`
}
