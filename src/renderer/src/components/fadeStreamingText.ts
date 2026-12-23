interface MarkdownNode {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: MarkdownNode[]
}

interface TextLocation {
  parent: MarkdownNode
  node: MarkdownNode
  start: number
  end: number
  canFade: boolean
}

const maxFadeNodes = 8
const maxFadeCharacters = 256

/** Fade the appended visible text while leaving the Markdown structure intact. */
export function fadeStreamingText(tree: MarkdownNode, previous: string): string {
  const locations: TextLocation[] = []
  let text = ''
  function visit(parent: MarkdownNode, canFade: boolean): void {
    const classes = parent.properties?.className
    const allowed = canFade && !(Array.isArray(classes) && classes.includes('search-citation'))
    for (const node of parent.children ?? []) {
      if (node.type === 'text' && typeof node.value === 'string') {
        const start = text.length
        text += node.value
        locations.push({ parent, node, start, end: text.length, canFade: allowed })
      } else visit(node, allowed)
    }
  }
  visit(tree, true)
  if (!text.startsWith(previous) || text.length === previous.length) return text

  const fadeStart = Math.max(previous.length, text.length - maxFadeCharacters)
  let wrapped = 0
  for (const location of locations.reverse()) {
    if (wrapped >= maxFadeNodes) break
    if (!location.canFade || location.end <= fadeStart || !location.node.value) continue
    const children = location.parent.children!
    const index = children.indexOf(location.node)
    let split = Math.max(0, fadeStart - location.start)
    if (split > 0 && /[\uDC00-\uDFFF]/.test(location.node.value[split] ?? '')) split--
    const prefix = location.node.value.slice(0, split)
    const suffix = location.node.value.slice(split)
    const replacement: MarkdownNode[] = []
    if (prefix) replacement.push({ ...location.node, value: prefix })
    replacement.push({
      type: 'element',
      tagName: 'span',
      properties: { className: ['streaming-token-fade'], 'data-streaming-fade': location.end },
      children: [{ ...location.node, value: suffix }]
    })
    children.splice(index, 1, ...replacement)
    wrapped++
  }
  return text
}
