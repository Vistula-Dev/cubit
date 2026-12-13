import type { z } from 'zod'
import type { runtimeTurnParamsSchema } from '../runtimeProtocol.ts'

export function extractJsonText(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  return (fenced ? fenced[1] : trimmed).trim()
}

export function buildAcpPrompt(
  input: z.infer<typeof runtimeTurnParamsSchema>['input'],
  instructions: string | undefined,
  outputSchema: Record<string, unknown> | undefined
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
