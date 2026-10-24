export interface ClickUpListInput {
  ids: string[]
  error: string | null
}

export function parseClickUpLists(value: string): ClickUpListInput {
  const ids: string[] = []
  for (const entry of value.split(/[\s,]+/).filter(Boolean)) {
    if (/^\d+$/.test(entry)) {
      ids.push(entry)
      continue
    }
    try {
      const url = new URL(entry)
      const match = url.pathname.match(/^\/\d+\/v\/(?:l\/li|li|l)\/(\d+)\/?$/)
      if (url.protocol === 'https:' && url.hostname === 'app.clickup.com' && match) {
        ids.push(match[1])
        continue
      }
    } catch {
      /* A non-URL entry is reported with the other invalid inputs. */
    }
    return {
      ids: [],
      error:
        'Paste a ClickUp List link or a numeric List ID. Task and Space links cannot be used here.'
    }
  }
  const unique = [...new Set(ids)]
  return unique.length > 50
    ? { ids: [], error: 'Connect up to 50 Lists per Project.' }
    : { ids: unique, error: null }
}
