export type SpecificationChange = 'unchanged' | 'removed' | 'added' | 'edited'
export interface SpecificationDiffPart {
  text: string
  change: SpecificationChange
}

const words = (text: string): string[] => text.match(/\s*\S+|\s+$/g) ?? []

export function specificationDiff(
  before: string,
  after: string,
  tokenize: (text: string) => string[] = words
): { before: SpecificationDiffPart[]; after: SpecificationDiffPart[] } {
  const left = tokenize(before)
  const right = tokenize(after)
  const output = { before: [] as SpecificationDiffPart[], after: [] as SpecificationDiffPart[] }
  const append = (side: 'before' | 'after', text: string, change: SpecificationChange): void => {
    if (!text) return
    const last = output[side].at(-1)
    if (last?.change === change) last.text += text
    else output[side].push({ text, change })
  }
  let i = 0
  let j = 0
  const equal = (): void => {
    append('before', left[i], 'unchanged')
    append('after', right[j], 'unchanged')
    i++
    j++
  }
  while (i < left.length && j < right.length && left[i] === right[j]) equal()
  let endLeft = left.length
  let endRight = right.length
  while (endLeft > i && endRight > j && left[endLeft - 1] === right[endRight - 1]) {
    endLeft--
    endRight--
  }
  const rows = endLeft - i + 1
  const columns = endRight - j + 1
  let lengths: Uint32Array | undefined
  // shortcut: very large changed passages are grouped as edits; use a linear-space diff for finer detail.
  if (rows * columns <= 250_000) {
    lengths = new Uint32Array(rows * columns)
    for (let a = rows - 2; a >= 0; a--)
      for (let b = columns - 2; b >= 0; b--)
        lengths[a * columns + b] =
          left[i + a] === right[j + b]
            ? lengths[(a + 1) * columns + b + 1] + 1
            : Math.max(lengths[(a + 1) * columns + b], lengths[a * columns + b + 1])
  }
  const startLeft = i
  const startRight = j
  let removed = ''
  let added = ''
  const flush = (): void => {
    const edited = Boolean(removed && added)
    append('before', removed, edited ? 'edited' : 'removed')
    append('after', added, edited ? 'edited' : 'added')
    removed = ''
    added = ''
  }
  while (i < endLeft || j < endRight) {
    if (i < endLeft && j < endRight && left[i] === right[j]) {
      flush()
      equal()
    } else if (
      i < endLeft &&
      (j === endRight ||
        !lengths ||
        lengths[(i - startLeft + 1) * columns + j - startRight] >=
          lengths[(i - startLeft) * columns + j - startRight + 1])
    ) {
      removed += left[i++]
    } else {
      added += right[j++]
    }
  }
  flush()
  while (i < left.length && j < right.length) equal()
  return output
}
