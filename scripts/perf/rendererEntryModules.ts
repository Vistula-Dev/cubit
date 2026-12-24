export interface RendererChunk {
  fileName: string
  isEntry: boolean
  imports: string[]
  modules: Record<string, unknown>
}

const serverModule =
  /(?:^|[/\\])react-dom[/\\](?:server(?:\.[^/\\?]+)?|cjs[/\\]react-dom-server[^/\\?]*)(?:\?|$)/

/** Finds server-rendering modules reachable through an entry's static imports. */
export function eagerReactDomServerModules(chunks: RendererChunk[]): string[] {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const pending = chunks.filter(({ isEntry }) => isEntry).map(({ fileName }) => fileName)
  const visited = new Set<string>()
  const found = new Set<string>()
  while (pending.length) {
    const name = pending.pop()!
    if (visited.has(name)) continue
    visited.add(name)
    if (serverModule.test(name)) found.add(name)
    const chunk = byName.get(name)
    if (!chunk) continue
    for (const id of Object.keys(chunk.modules)) if (serverModule.test(id)) found.add(id)
    pending.push(...chunk.imports)
  }
  return [...found].sort()
}
