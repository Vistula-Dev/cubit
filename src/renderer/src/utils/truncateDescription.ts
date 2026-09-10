export const projectDescriptionLimit = 150

export function truncateDescription(description: string, limit: number): string {
  if (description.length <= limit) return description

  const preview = description.slice(0, limit)
  const wordBoundary = preview.search(/\s+\S*$/)
  const wordSafePreview = wordBoundary === -1 ? preview : preview.slice(0, wordBoundary)

  return `${wordSafePreview.trimEnd().replace(/\p{P}+$/u, '')}…`
}
