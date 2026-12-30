import {
  specificationDiff,
  type SpecificationDiffPart
} from '../../components/ideas/specificationDiff.ts'

export interface DraftDiffPart {
  text: string
  change: SpecificationDiffPart['change'] | 'omitted'
}

export interface DraftDiff {
  before: DraftDiffPart[]
  after: DraftDiffPart[]
}

/** Characters of unchanged text kept next to a change. */
const contextLength = 80
/** Shorter unchanged stretches are not worth omitting. */
const minimumOmitted = 120

const lines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? []
const listItems = (text: string): string[] => text.match(/, |(?:(?!, ).)+/gs) ?? []

/** Compares list values item by item. */
export function listDiff(before: string, after: string): DraftDiff {
  return specificationDiff(before, after, listItems)
}

function leadingContext(text: string): string {
  const slice = text.slice(0, contextLength)
  const line = slice.lastIndexOf('\n')
  return slice.slice(0, line > contextLength / 4 ? line : slice.lastIndexOf(' ')).trimEnd()
}

function trailingContext(text: string): string {
  const slice = text.slice(-contextLength)
  const line = slice.indexOf('\n')
  const start = line >= 0 && line < (contextLength * 3) / 4 ? line : slice.indexOf(' ')
  return slice.slice(start + 1).trimStart()
}

function omitUnchanged(parts: DraftDiffPart[]): DraftDiffPart[] {
  return parts.flatMap((part, index): DraftDiffPart[] => {
    if (part.change !== 'unchanged') return [part]
    const head = index === 0 ? '' : leadingContext(part.text)
    const tail = index === parts.length - 1 ? '' : trailingContext(part.text)
    if (part.text.length - head.length - tail.length < minimumOmitted) return [part]
    return [
      { text: head, change: 'unchanged' },
      { text: 'Unchanged text omitted', change: 'omitted' },
      { text: tail, change: 'unchanged' }
    ]
  })
}

/**
 * Compares long text by line first, so that distant edits stay separate, then by word within each
 * edited passage. Long unchanged stretches are omitted.
 */
export function descriptionDiff(before: string, after: string): DraftDiff {
  const passages = specificationDiff(before, after, lines)
  const edited = (side: keyof DraftDiff): string[] =>
    passages[side].filter((part) => part.change === 'edited').map((part) => part.text)
  const left = edited('before')
  const right = edited('after')
  const detail = (side: keyof DraftDiff): DraftDiffPart[] => {
    let passage = 0
    const parts = passages[side].flatMap((part) => {
      if (part.change !== 'edited') return [part]
      const index = passage++
      return specificationDiff(left[index], right[index])[side]
    })
    const merged: DraftDiffPart[] = []
    for (const part of parts) {
      const last = merged.at(-1)
      if (last?.change === part.change) last.text += part.text
      else merged.push({ ...part })
    }
    return omitUnchanged(merged)
  }
  return { before: detail('before'), after: detail('after') }
}
