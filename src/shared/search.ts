export interface SearchFragment {
  text: string
  highlighted: boolean
}

export function matchSearch(value: string, query: string, fuzzy = true): number[] | null {
  const text = value.toLowerCase()
  const needle = query.trim().toLowerCase()
  if (!needle) return null
  const exact = text.indexOf(needle)
  if (exact !== -1) return Array.from({ length: needle.length }, (_, index) => exact + index)
  if (!fuzzy) return null
  const maxGap = 5
  for (
    let start = text.indexOf(needle[0]);
    start !== -1;
    start = text.indexOf(needle[0], start + 1)
  ) {
    const positions = [start]
    let cursor = start + 1
    for (let index = 1; index < needle.length; index++) {
      const position = text.indexOf(needle[index], cursor)
      if (position === -1 || position - cursor > maxGap) break
      positions.push(position)
      cursor = position + 1
    }
    if (positions.length === needle.length) return positions
  }
  return null
}

export function searchSnippet(value: string, positions: number[]): SearchFragment[] {
  // Limit context scanning even when a transcript contains enormous words or whitespace.
  const limit = 512
  let start = positions[0]
  let end = positions.at(-1)! + 1
  const lower = Math.max(0, start - limit)
  const upper = Math.min(value.length, end + limit)
  let words = 0
  while (start > lower && !/\s/.test(value[start - 1])) start--
  while (start > lower && words < 3) {
    let cursor = start
    while (cursor > lower && /\s/.test(value[cursor - 1])) cursor--
    if (cursor === lower && (cursor === 0 || /\s/.test(value[cursor]))) break
    start = cursor
    while (start > lower && !/\s/.test(value[start - 1])) start--
    words++
  }
  words = 0
  while (end < upper && !/\s/.test(value[end])) end++
  while (end < upper && words < 3) {
    let cursor = end
    while (cursor < upper && /\s/.test(value[cursor])) cursor++
    if (cursor === upper) break
    end = cursor
    while (end < upper && !/\s/.test(value[end])) end++
    words++
  }
  const hits = new Set(positions)
  const fragments: SearchFragment[] = []
  if (start > 0) fragments.push({ text: '...', highlighted: false })
  for (let index = start; index < end; index++) {
    const highlighted = hits.has(index)
    const previous = fragments.at(-1)
    if (previous?.highlighted === highlighted) previous.text += value[index]
    else fragments.push({ text: value[index], highlighted })
  }
  if (end < value.length && /\S/.test(value.slice(end, Math.min(value.length, end + limit))))
    fragments.push({ text: '...', highlighted: false })
  return fragments
}

export function matchSearchContent(
  name: string,
  contents: string[],
  query: string,
  fuzzy = true
): { snippet?: SearchFragment[] } | null {
  if (matchSearch(name, query, fuzzy)) return {}
  for (const content of contents) {
    const positions = matchSearch(content, query, fuzzy)
    if (positions) return { snippet: searchSnippet(content, positions) }
  }
  return null
}

/** Stops matching once it finds more results than can be displayed. */
export function collectSearchResults<Candidate, Result>(
  candidates: Iterable<Candidate>,
  match: (candidate: Candidate) => Result | null,
  limit = 50
): { results: Result[]; truncated: boolean } {
  const results: Result[] = []
  for (const candidate of candidates) {
    const result = match(candidate)
    if (result === null) continue
    if (results.length >= limit) return { results, truncated: true }
    results.push(result)
  }
  return { results, truncated: false }
}
