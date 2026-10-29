export function clickUpDate(value: string | number | null | undefined): string {
  if (value == null) return ''
  const date = new Date(Number(value))
  if (!Number.isFinite(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
