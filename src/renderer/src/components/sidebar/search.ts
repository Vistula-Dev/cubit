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
  const words = [...value.matchAll(/\S+/g)]
  const first = words.findIndex((word) => word.index + word[0].length > positions[0])
  const last = words.findIndex((word) => word.index + word[0].length > positions.at(-1)!)
  const start = words[Math.max(0, first - 3)]?.index ?? 0
  const endWord = words[Math.min(words.length - 1, last + 3)]
  const end = endWord ? endWord.index + endWord[0].length : value.length
  const hits = new Set(positions)
  const fragments: SearchFragment[] = []
  if (start > 0) fragments.push({ text: '...', highlighted: false })
  for (let index = start; index < end; index++) {
    const highlighted = hits.has(index)
    const previous = fragments.at(-1)
    if (previous?.highlighted === highlighted) previous.text += value[index]
    else fragments.push({ text: value[index], highlighted })
  }
  if (end < value.trimEnd().length) fragments.push({ text: '...', highlighted: false })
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
