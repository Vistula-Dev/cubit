export interface RendererChunk {
  fileName: string
  isEntry: boolean
  imports: string[]
  modules: Record<string, unknown>
}

const serverModule =
  /(?:^|[/\\])react-dom[/\\](?:server(?:\.[^/\\?]+)?|cjs[/\\]react-dom-server[^/\\?]*)(?:\?|$)/

export function staticImports(
  chunks: RendererChunk[],
  entries = chunks.filter((chunk) => chunk.isEntry)
): Set<string> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const pending = entries.map(({ fileName }) => fileName)
  const visited = new Set<string>()
  while (pending.length) {
    const name = pending.pop()!
    if (visited.has(name)) continue
    visited.add(name)
    const chunk = byName.get(name)
    if (!chunk) continue
    pending.push(...chunk.imports)
  }
  return visited
}

export function eagerModules(chunks: RendererChunk[], pattern: RegExp): string[] {
  const reachable = staticImports(chunks)
  const ids = new Set(reachable)
  for (const chunk of chunks)
    if (reachable.has(chunk.fileName)) for (const id of Object.keys(chunk.modules)) ids.add(id)
  return [...ids].filter((id) => pattern.test(id)).sort()
}

export function eagerReactDomServerModules(chunks: RendererChunk[]): string[] {
  return eagerModules(chunks, serverModule)
}
