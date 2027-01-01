/** The parts of a Markdown syntax tree node that text replacements touch. */
export interface MarkdownNode {
  type: string
  value?: string
  url?: string
  data?: { hProperties: { className: string[] } }
  children?: MarkdownNode[]
}

/** Replaces every match in the text of a Markdown tree, except in links and code. */
export function replaceMarkdownText(
  tree: MarkdownNode,
  pattern: RegExp,
  replace: (match: RegExpExecArray) => MarkdownNode[]
): void {
  if (!tree.children || tree.type === 'link' || tree.type === 'linkReference') return
  for (let index = 0; index < tree.children.length; index++) {
    const child = tree.children[index]
    if (child.type !== 'text' || !child.value) {
      replaceMarkdownText(child, pattern, replace)
      continue
    }
    const parts: MarkdownNode[] = []
    let start = 0
    for (const match of child.value.matchAll(pattern)) {
      if (match.index > start)
        parts.push({ type: 'text', value: child.value.slice(start, match.index) })
      parts.push(...replace(match))
      start = match.index + match[0].length
    }
    if (!parts.length) continue
    if (start < child.value.length) parts.push({ type: 'text', value: child.value.slice(start) })
    tree.children.splice(index, 1, ...parts)
    index += parts.length - 1
  }
}
