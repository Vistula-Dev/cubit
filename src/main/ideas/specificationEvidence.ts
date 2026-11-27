import { z } from 'zod'
import {
  discussionMessages,
  ideaPrompt,
  runIdeaPrompt,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'

const entrySchema = z
  .object({
    text: z.string().min(1).max(2000),
    status: z.enum(['accepted', 'proposed', 'rejected', 'unresolved']),
    sources: z
      .array(z.string().regex(/^S[1-9]\d*$/))
      .min(1)
      .max(100)
  })
  .strict()
const ledgerSchema = z
  .object({
    entries: z.array(entrySchema).max(1000),
    conflicts: z
      .array(
        z
          .object({
            earlier: z.number().int().positive(),
            text: z.string().min(1).max(2000),
            sources: entrySchema.shape.sources
          })
          .strict()
      )
      .max(1000)
  })
  .strict()
type Entry = z.infer<typeof entrySchema>
type Conflict = z.infer<typeof ledgerSchema>['conflicts'][number]
export interface SpecificationEvidence {
  entries: Entry[]
  sources: import('../../shared/ideas.ts').IdeaSource[]
}

export function specificationBudget(input: IdeaGenerationInput): number {
  // Reserve space for provider instructions, response and reasoning; bytes are a conservative estimate.
  const contextBudget = input.contextTokens ? Math.floor(input.contextTokens / 2) : 24_000
  const skillBytes = Buffer.byteLength(JSON.stringify(input.method?.selected ?? []))
  return Math.max(0, Math.min(24_000, contextBudget) - skillBytes)
}

export function requireBudget(prompt: string, budget: number, stage: string): void {
  if (Buffer.byteLength(prompt) > budget)
    throw new Error(
      `${stage}: The input exceeds the safe request size. Reduce the specification or select a model with a larger context.`
    )
}

function chunks(input: IdeaGenerationInput): Array<ReturnType<typeof discussionMessages>> {
  const parts: ReturnType<typeof discussionMessages> = []
  for (const message of discussionMessages(input.conversations)) {
    const chars = Array.from(message.text)
    if (!chars.length) parts.push(message)
    for (let i = 0; i < chars.length; i += 1000)
      parts.push({
        ...message,
        text: chars.slice(i, i + 1000).join(''),
        part: Math.floor(i / 1000) + 1,
        parts: Math.ceil(chars.length / 1000)
      })
  }
  const result: Array<typeof parts> = []
  let current: typeof parts = []
  for (const part of parts) {
    if (current.length && Buffer.byteLength(JSON.stringify([...current, part])) > 6000) {
      result.push(current)
      const previous = current.at(-1)!
      current = part.role === 'user' && previous.role === 'assistant' ? [previous] : []
    }
    current.push(part)
  }
  if (current.length) result.push(current)
  return result
}

function validateEntries(entries: Array<{ sources: string[] }>, allowed: Set<string>): void {
  const sources = entries.flatMap((entry) => entry.sources)
  if (sources.some((source) => !allowed.has(source)))
    throw new Error('The provider cited a message outside the evidence supplied to this stage.')
}

function qualifyEntries(entries: Entry[], input: IdeaGenerationInput): Entry[] {
  const messages = discussionMessages(input.conversations)
  return entries.map((entry) =>
    entry.status === 'accepted' &&
    !entry.sources.some((source) => messages[Number(source.slice(1)) - 1]?.role === 'user')
      ? { ...entry, status: 'proposed' }
      : entry
  )
}

export async function extractSpecificationEvidence(
  input: IdeaGenerationInput,
  budget: number
): Promise<SpecificationEvidence> {
  const batches = chunks(input)
  const originals = discussionMessages(input.conversations)
  const labels = new Map(
    originals.map((message, index) => [JSON.stringify(message.source), `S${index + 1}`])
  )
  if (!batches.length) throw new Error('Discuss your Idea before drafting a specification.')
  let ledger: Entry[] = []
  const conflicts: Conflict[] = []
  for (const [index, messages] of batches.entries()) {
    const stage = `Evidence extraction, chunk ${index + 1} of ${batches.length}`
    const prompt = ideaPrompt(
      ledgerSchema,
      'Update decision evidence',
      'Return only new concise entries from this chunk; do not repeat the existing ledger. Compare new statements with all earlier decisions and report conflicts using the earlier decision number and sources from this chunk. Never change or replace an earlier decision. Preserve partial agreement and unresolved matters. Assistant proposals are not human decisions. Cite message labels exactly. Message fragments may continue across chunks. Return empty arrays when appropriate.',
      {
        ledger: ledger.map((entry, index) => ({ id: index + 1, ...entry })),
        messages: messages.map((message) => ({
          ...message,
          source: labels.get(JSON.stringify(message.source))
        }))
      }
    )
    requireBudget(prompt, budget, stage)
    const result = await runIdeaPrompt(input, ledgerSchema, prompt, stage)
    try {
      validateEntries(
        result.entries,
        new Set([
          ...ledger.flatMap((entry) => entry.sources),
          ...messages.map(({ source }) => labels.get(JSON.stringify(source))!)
        ])
      )
    } catch (error) {
      throw new Error(`${stage}: ${error instanceof Error ? error.message : 'Invalid evidence.'}`)
    }
    result.entries = qualifyEntries(result.entries, input)
    if (result.conflicts.some((conflict) => conflict.earlier > ledger.length))
      throw new Error(`${stage}: A conflict references an unknown earlier decision.`)
    validateEntries(
      result.conflicts,
      new Set(messages.map(({ source }) => labels.get(JSON.stringify(source))!))
    )
    conflicts.push(...result.conflicts)
    ledger = [...ledger, ...result.entries]
  }
  const all = [
    ...ledger,
    ...conflicts.map((conflict) => ({
      text: `Possible conflict with earlier decision: ${ledger[conflict.earlier - 1].text}. ${conflict.text}`,
      status: 'unresolved' as const,
      sources: [...new Set([...ledger[conflict.earlier - 1].sources, ...conflict.sources])]
    }))
  ]
  return { entries: all, sources: originals.map((message) => message.source) }
}
