export function parseClickUpTask(value: string): string | null {
  const input = value.trim()
  if (/^[a-zA-Z0-9_-]{1,200}$/.test(input)) return input
  try {
    const url = new URL(input)
    const match = url.pathname.match(/^\/t\/([a-zA-Z0-9_-]{1,200})\/?$/)
    if (url.protocol === 'https:' && url.hostname === 'app.clickup.com' && match) return match[1]
  } catch {
    // Invalid links are reported by the import form.
  }
  return null
}
