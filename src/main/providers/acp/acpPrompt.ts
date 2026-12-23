import type { RuntimeInput } from '../AgentRuntimeProcess.ts'

/** Extracts the JSON value from a reply that may wrap it in prose or a code fence. */
export function extractJsonText(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  const body = (fenced ?? text).trim()
  const start = body.search(/[{[]/)
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  return start >= 0 && end > start ? body.slice(start, end + 1) : body
}

/** Builds an ACP prompt: instructions, skills, user content, then the output contract. */
export function buildAcpPrompt(
  input: RuntimeInput[],
  instructions: string | undefined,
  outputSchema: object | undefined
): object[] {
  const blocks: object[] = []
  if (instructions) blocks.push({ type: 'text', text: instructions })
  const skills = input.flatMap((item) =>
    item.type === 'skill' ? [item.path ? `${item.name} (${item.path})` : item.name] : []
  )
  if (skills.length) {
    blocks.push({
      type: 'text',
      text: `Use these skills for this request: ${skills.join(', ')}`
    })
  }
  for (const item of input) {
    if (item.type === 'text' && item.text) blocks.push({ type: 'text', text: item.text })
    if (item.type !== 'image') continue
    const match = item.url.match(/^data:(image\/[\w.+-]+);base64,(.+)$/)
    if (match) blocks.push({ type: 'image', mimeType: match[1], data: match[2] })
  }
  if (outputSchema) {
    blocks.push({
      type: 'text',
      text: `Respond with ONLY valid JSON matching this JSON Schema (no markdown fences or extra text):\n${JSON.stringify(outputSchema)}`
    })
  }
  return blocks
}
