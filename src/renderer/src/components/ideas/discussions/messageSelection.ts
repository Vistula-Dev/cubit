import type { IdeaMessage } from './ideaMessageContext'

/** The selected part of one message. */
export interface SelectedMessage {
  message: IdeaMessage
  element: HTMLElement
  range: Range
}

const messageAttribute = 'data-idea-message'
const blockSelector = 'p, li, td, th, h1, h2, h3, h4, h5, h6, pre'
/** Blocks that stand apart from the text around them. */
const separateSelector =
  'p, pre, blockquote, table, thead, tbody, tr, ul, ol, li, hr, h1, h2, h3, h4, h5, h6, .code-block'
/** Content that is drawn without text. */
const voidSelector = 'img, hr, br, input'

/** Lets a selection name the message that an element draws. */
export function messageAttributes(message: IdeaMessage): Record<string, string> {
  return { [messageAttribute]: JSON.stringify(message) }
}

function readMessage(element: HTMLElement): IdeaMessage {
  return JSON.parse(element.getAttribute(messageAttribute)!) as IdeaMessage
}

/** The selected parts of the messages in an area, without what is drawn between the messages. */
export function readSelectedMessages(area: HTMLElement): SelectedMessage[] {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return []
  const selected = selection.getRangeAt(0)
  if (!selected.intersectsNode(area)) return []
  return [...area.querySelectorAll<HTMLElement>(`[${messageAttribute}]`)].flatMap((element) => {
    if (!selected.intersectsNode(element)) return []
    const range = document.createRange()
    range.selectNodeContents(element)
    if (selected.compareBoundaryPoints(Range.START_TO_START, range) > 0)
      range.setStart(selected.startContainer, selected.startOffset)
    if (selected.compareBoundaryPoints(Range.END_TO_END, range) < 0)
      range.setEnd(selected.endContainer, selected.endOffset)
    return range.toString().trim() ? [{ message: readMessage(element), element, range }] : []
  })
}

function leaves(root: Node): Node[] {
  return root.hasChildNodes() ? [...root.childNodes].flatMap(leaves) : [root]
}

function isBlank(node: Node): boolean {
  return (
    !node.textContent?.trim() &&
    !(node instanceof Element && (node.matches(voidSelector) || node.querySelector(voidSelector)))
  )
}

/** Leaves only the kept leaves, and every cell of a table so that its columns stay aligned. */
function prune(node: Node, kept: ReadonlySet<Node>): void {
  for (const child of [...node.childNodes]) {
    if (!child.hasChildNodes()) {
      if (!kept.has(child) && !(child instanceof Element && child.matches('td, th'))) child.remove()
      continue
    }
    prune(child, kept)
    if (child instanceof Element && !child.matches('td, th, tr') && isBlank(child)) child.remove()
  }
}

function holdsAny(element: Element, nodes: ReadonlySet<Node>): boolean {
  return [...nodes].some((node) => element.contains(node) && !isBlank(node))
}

/**
 * Keeps a table only if several of its cells are selected, with the rows that they are in. The
 * header names the columns, so Markdown, which has no table without one, always gets it.
 */
function reduceTable(table: HTMLTableElement, kept: Set<Node>, withHeader: boolean): void {
  const cells = [...table.querySelectorAll('td, th')].filter((cell) => holdsAny(cell, kept))
  if (cells.length < 2) {
    table.replaceWith(...cells.flatMap((cell) => [...cell.childNodes]))
    return
  }
  for (const row of [...table.rows]) {
    if (withHeader && row.parentElement?.matches('thead'))
      for (const leaf of leaves(row)) kept.add(leaf)
    else if (!holdsAny(row, kept)) row.remove()
  }
}

/** A copy of the selected part of a message that keeps the lists, tables and styles around it. */
function copySelected({ element, range }: SelectedMessage, withHeader: boolean): HTMLElement {
  const copy = element.cloneNode(true) as HTMLElement
  const copies = leaves(copy)
  const kept = new Set<Node>()
  const texts = new Map<Node, string>()
  leaves(element).forEach((original, index) => {
    if (!range.intersectsNode(original)) return
    if (original instanceof Text) {
      const text = original.data.slice(
        original === range.startContainer ? range.startOffset : 0,
        original === range.endContainer ? range.endOffset : undefined
      )
      if (!text) return
      texts.set(copies[index], text)
    }
    kept.add(copies[index])
  })
  for (const table of copy.querySelectorAll('table')) reduceTable(table, kept, withHeader)
  // The header of a table that stays is copied whole.
  for (const [node, text] of texts)
    if (!withHeader || !node.parentElement?.closest('thead')) node.textContent = text
  for (const control of copy.querySelectorAll('button, [aria-hidden]')) control.remove()
  prune(copy, kept)
  return copy
}

function textOf(node: Node): string {
  if (node instanceof Text) {
    if (node.parentElement?.closest('pre')) return node.data
    const betweenBlocks = [node.previousSibling, node.nextSibling].some(
      (sibling) => sibling instanceof Element && sibling.matches(separateSelector)
    )
    return betweenBlocks && !node.data.trim() ? '' : node.data.replace(/\s*\n\s*/g, ' ')
  }
  if (!(node instanceof Element)) return ''
  if (node.matches('br')) return '\n'
  if (node.matches('tr'))
    return `${[...node.children].map((cell) => textOf(cell).trim()).join('\t')}\n`
  const text = [...node.childNodes].map(textOf).join('')
  if (node.matches('li')) return `${text.trim()}\n`
  if (node.matches('thead, tbody')) return text
  if (node.matches('li > ul, li > ol')) return `\n${text}`
  return node.matches(separateSelector) ? `${text.trim()}\n\n` : text
}

/** The selected text without Markdown, with its paragraphs, list items and rows on own lines. */
export function selectedText(selected: SelectedMessage): string {
  return textOf(copySelected(selected, false))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function selectedMarkdown(selected: SelectedMessage): Promise<string> {
  const { convertHtmlToMarkdown } = await import('../../../utils/convertHtmlToMarkdown')
  return (await convertHtmlToMarkdown(copySelected(selected, true).innerHTML)).trim()
}

/** The sentences of a message in reading order. Blocks of code count as one. */
function sentenceRanges(element: HTMLElement): Range[] {
  const blocks = new Map<Element, Text[]>()
  for (const node of leaves(element)) {
    if (!(node instanceof Text) || !node.data.trim()) continue
    const block = node.parentElement!.closest(blockSelector) ?? element
    blocks.set(block, [...(blocks.get(block) ?? []), node])
  }
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })
  return [...blocks].flatMap(([block, nodes]) => {
    const text = nodes.map(({ data }) => data).join('')
    const sentences = block.matches('pre')
      ? [{ segment: text, index: 0 }]
      : // A line break in Markdown is drawn as a space, but would end the sentence here.
        [...segmenter.segment(text.replace(/\s/g, ' '))]
    return sentences.flatMap(({ segment, index }) => {
      if (!segment.trim()) return []
      const range = document.createRange()
      const start = index + segment.length - segment.trimStart().length
      const end = index + segment.trimEnd().length
      let offset = 0
      for (const node of nodes) {
        const next = offset + node.length
        if (start >= offset && start < next) range.setStart(node, start - offset)
        if (end > offset && end <= next) range.setEnd(node, end - offset)
        offset = next
      }
      return [range]
    })
  })
}

/** Selects the sentence after or before the selected one, or the first or last of the message. */
export function selectSentence(element: HTMLElement, direction: 'next' | 'previous'): void {
  const sentences = sentenceRanges(element)
  const selection = window.getSelection()
  const selected = selection?.rangeCount ? selection.getRangeAt(0) : null
  const current =
    selected && !selected.collapsed && element.contains(selected.startContainer) ? selected : null
  const distance = (range: Range): number =>
    current ? range.compareBoundaryPoints(Range.START_TO_START, current) : 0
  const sentence =
    direction === 'next'
      ? sentences.find((range) => !current || distance(range) > 0)
      : sentences.findLast((range) => !current || distance(range) < 0)
  if (!sentence) return
  selection?.removeAllRanges()
  selection?.addRange(sentence)
  sentence.startContainer.parentElement?.scrollIntoView({ block: 'nearest' })
}
