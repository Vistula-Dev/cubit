export function searchOptionId(key: string): string {
  return `search-option-${encodeURIComponent(key)}`
}

export function resolveSelectedKey(
  results: readonly { key: string }[],
  selectedKey: string | null
): string | null {
  if (selectedKey && results.some((item) => item.key === selectedKey)) return selectedKey
  return results[0]?.key ?? null
}

export function stepSelectedKey(
  results: readonly { key: string }[],
  currentKey: string | null,
  delta: -1 | 1
): string | null {
  if (!results.length) return null
  const index = results.findIndex((item) => item.key === currentKey)
  if (index < 0) return delta > 0 ? results[0].key : results[results.length - 1].key
  const next = Math.max(0, Math.min(results.length - 1, index + delta))
  return results[next].key
}
