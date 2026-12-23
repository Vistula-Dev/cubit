export interface StreamingMarkdownParts {
  completed: string[]
  current: string
}

/** Split only at blank lines outside fenced code and container continuations. */
export function splitStreamingMarkdown(content: string): StreamingMarkdownParts {
  const lines = content.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const completed: string[] = []
  let start = 0
  let offset = 0
  let fence: { marker: string; length: number } | undefined
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const marker = line.match(/^\s*(?:>\s*)*(?:(?:[-+*]|\d+[.)])\s+)?(`{3,}|~{3,})/)
    if (marker) {
      const token = marker[1]
      if (!fence) fence = { marker: token[0], length: token.length }
      else if (
        token[0] === fence.marker &&
        token.length >= fence.length &&
        !line.slice(marker[0].length).trim()
      )
        fence = undefined
    }
    const next = lines[index + 1]
    if (
      !fence &&
      /^\s*$/.test(line) &&
      next &&
      !/^\s*$/.test(next) &&
      !/^(?:\s|>|[-+*]\s|\d+[.)]\s)/.test(next)
    ) {
      const part = content.slice(start, offset).trimEnd()
      if (part) completed.push(part)
      start = offset + line.length
    }
    offset += line.length
  }
  return { completed, current: content.slice(start) }
}
