import { parseGitDiff } from './parseGitDiff'

export function initialDiffExpansion(
  sections: { section: string; name: string }[],
  file?: string
): Set<number> {
  if (file) return new Set(sections.flatMap(({ name }, index) => (name === file ? [index] : [])))
  const result = new Set<number>()
  let rows = 0
  for (const [index, { section }] of sections.entries()) {
    const changed = section
      .split(/\r?\n/)
      .filter(
        (line) =>
          (line.startsWith('+') && !line.startsWith('+++ ')) ||
          (line.startsWith('-') && !line.startsWith('--- '))
      ).length
    if (changed > 1000) continue
    const count = parseGitDiff(section, true).length
    if (result.size >= 5 || rows + count > 500) break
    result.add(index)
    rows += count
  }
  return result
}
