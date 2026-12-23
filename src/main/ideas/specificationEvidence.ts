import { UserFacingError } from '../UserFacingError.ts'
import { z } from 'zod'
import {
  discussionMessages,
  ideaPrompt,
  ideaPromptRetryReserveBytes,
  InvalidIdeaResponse,
  runIdeaPrompt,
  type DiscussionMessage,
  type IdeaGenerationInput,
  type IdeaPrompt
} from './generateIdeaContent.ts'
import type { IdeaSource } from '../../shared/ideas/ideas.ts'

export const evidenceLabelSchema = z.string().regex(/^S[1-9]\d*$/)

export function evidenceLabelIndex(label: string): number {
  return Number(label.slice(1)) - 1
}

const entrySchema = z
  .object({
    text: z.string().min(1).max(2000),
    status: z.enum(['accepted', 'proposed', 'rejected', 'unresolved']),
    sources: z.array(evidenceLabelSchema).min(1).max(100)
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
export type SpecificationEvidenceEntry = z.infer<typeof entrySchema>
type Conflict = z.infer<typeof ledgerSchema>['conflicts'][number]
type LedgerViewEntry = SpecificationEvidenceEntry & { id: number }
export interface SpecificationEvidence {
  entries: SpecificationEvidenceEntry[]
  sources: IdeaSource[]
}

const bytesPerToken = 3
// Used when the provider does not report a context size; Codex and Claude Code targets have large contexts.
const unknownContextRequestBytes = 90_000
// Upper bound for one request, in line with the earlier 90,000-character direct limit.
const maxRequestBytes = 96_000
const fragmentChars = 1000
const extractionInstructions =
  'Return only new concise entries from this chunk; do not repeat the existing ledger. Compare new statements with the earlier decisions shown in the ledger and report conflicts using the earlier decision id and sources from this chunk. Never change or replace an earlier decision. Preserve partial agreement and unresolved matters. Assistant proposals are not human decisions. Cite message labels exactly. Message fragments may continue across chunks. A message marked contextOnly was already processed: use it only to interpret the following messages and never extract entries from it alone. Return empty arrays when appropriate.'

export function specificationBudget(input: IdeaGenerationInput): number {
  // Half of the context is reserved for provider instructions, the response and reasoning.
  const contextBudget = input.contextTokens
    ? Math.floor((input.contextTokens * bytesPerToken) / 2)
    : unknownContextRequestBytes
  const skillBytes = Buffer.byteLength(JSON.stringify(input.method?.selected ?? []))
  return Math.max(
    0,
    Math.min(maxRequestBytes, contextBudget) - skillBytes - ideaPromptRetryReserveBytes
  )
}

export function requireBudget(prompt: string, budget: number, stage: string): void {
  if (Buffer.byteLength(prompt) > budget)
    throw new UserFacingError(
      `${stage}: The input exceeds the safe request size. Reduce the specification or select a model with a larger context.`
    )
}

/** Matches provider errors for an oversized input, not output-token or rate limits. */
function isContextOverflow(error: unknown): boolean {
  return (
    error instanceof Error &&
    /context_length_exceeded|maximum context length|exceeds? the (?:available )?context (?:window|size|length)|greater than the context length|ran out of room in the model's context window|prompt is too long/i.test(
      error.message
    )
  )
}

export type DirectPromptOutcome<T> = { result: T } | { stagedBudget: number }

/**
 * Runs the prompt directly when it fits. Otherwise returns the budget for the staged path,
 * halved when the provider rejected a prompt that fitted the estimate.
 */
export async function runDirectPrompt<T extends z.ZodType>(
  input: IdeaGenerationInput,
  schema: T,
  { budget, ...request }: Omit<IdeaPrompt<z.output<T>>, 'final'> & { budget: number }
): Promise<DirectPromptOutcome<z.output<T>>> {
  if (Buffer.byteLength(request.prompt) > budget) return { stagedBudget: budget }
  try {
    return { result: await runIdeaPrompt(input, schema, { ...request, final: true }) }
  } catch (error) {
    if (!isContextOverflow(error)) throw error
    return { stagedBudget: Math.floor(budget / 2) }
  }
}

function fragments(messages: DiscussionMessage[]): DiscussionMessage[] {
  return messages.flatMap((message) => {
    const chars = Array.from(message.text)
    if (!chars.length) return [message]
    const parts = Math.ceil(chars.length / fragmentChars)
    return Array.from({ length: parts }, (_, index) => ({
      ...message,
      text: chars.slice(index * fragmentChars, (index + 1) * fragmentChars).join(''),
      part: index + 1,
      parts
    }))
  })
}

/** Fits items in the additional bytes available beyond an empty JSON array. */
export function fitPromptItems<T>(items: readonly T[], availableBytes: number): T[] {
  const chosen: T[] = []
  for (const item of items) {
    const bytes = Buffer.byteLength(JSON.stringify(item)) + (chosen.length ? 1 : 0)
    if (bytes > availableBytes) continue
    chosen.push(item)
    availableBytes -= bytes
  }
  return chosen
}

/** Fits a text prefix without splitting a Unicode code point or undercounting JSON escapes. */
export function fitPromptText(text: string, availableBytes: number): string {
  if (Buffer.byteLength(JSON.stringify(text)) - 2 <= availableBytes) return text
  const prefix: string[] = []
  for (const character of text) {
    const bytes = Buffer.byteLength(JSON.stringify(character)) - 2
    if (bytes > availableBytes) break
    prefix.push(character)
    availableBytes -= bytes
  }
  return prefix.join('')
}

/** Selects the ledger entries shown to a chunk: decisions before rejections, newest first. */
function ledgerView(ledger: SpecificationEvidenceEntry[], limit: number): LedgerViewEntry[] {
  const indexed = ledger.map((entry, index) => ({ id: index + 1, ...entry })).reverse()
  return fitPromptItems(
    [
      ...indexed.filter((entry) => entry.status !== 'rejected'),
      ...indexed.filter((entry) => entry.status === 'rejected')
    ],
    limit
  ).sort((a, b) => a.id - b.id)
}

function requireSources(entries: Array<{ sources: string[] }>, allowed: Set<string>): void {
  if (entries.some((entry) => entry.sources.some((source) => !allowed.has(source))))
    throw new InvalidIdeaResponse(
      'You cited a message label outside the evidence supplied to this request. Cite only supplied labels.'
    )
}

function qualifyEntries(
  entries: SpecificationEvidenceEntry[],
  messages: DiscussionMessage[]
): SpecificationEvidenceEntry[] {
  return entries.map((entry) =>
    entry.status === 'accepted' &&
    !entry.sources.some((source) => messages[evidenceLabelIndex(source)]?.role === 'user')
      ? { ...entry, status: 'proposed' }
      : entry
  )
}

export async function extractSpecificationEvidence(
  input: IdeaGenerationInput,
  budget: number
): Promise<SpecificationEvidence> {
  const originals = discussionMessages(input.conversations)
  if (!originals.length)
    throw new UserFacingError('Discuss your Idea before drafting a specification.')
  const labels = new Map(
    originals.map((message, index) => [JSON.stringify(message.source), `S${index + 1}`])
  )
  const label = (message: DiscussionMessage): string => labels.get(JSON.stringify(message.source))!
  const parts = fragments(originals)
  let ledger: SpecificationEvidenceEntry[] = []
  const conflicts: Conflict[] = []
  let next = 0
  for (let chunk = 1; next < parts.length; chunk++) {
    const stage = `Evidence extraction, chunk ${chunk}`
    const build = (view: LedgerViewEntry[], messages: DiscussionMessage[]): string =>
      ideaPrompt(ledgerSchema, 'Update decision evidence', extractionInstructions, {
        ledger: view,
        messages: messages.map((message) => ({ ...message, source: label(message) }))
      })
    const view = ledgerView(ledger, Math.floor((budget - Buffer.byteLength(build([], []))) / 2))
    const fits = (messages: DiscussionMessage[]): boolean =>
      Buffer.byteLength(build(view, messages)) <= budget
    const previous = parts[next - 1]
    let messages: DiscussionMessage[] =
      previous?.role === 'assistant' && parts[next].role === 'user'
        ? [{ ...previous, contextOnly: true }]
        : []
    if (!fits([...messages, parts[next]])) messages = []
    requireBudget(build(view, [parts[next]]), budget, stage)
    while (next < parts.length && fits([...messages, parts[next]])) messages.push(parts[next++])
    const shown = new Set(view.map((entry) => entry.id))
    const chunkSources = new Set(messages.filter((m) => !m.contextOnly).map(label))
    const allowed = new Set([...view.flatMap((entry) => entry.sources), ...messages.map(label)])
    const result = await runIdeaPrompt(input, ledgerSchema, {
      prompt: build(view, messages),
      stage,
      validate: (response) => {
        requireSources(response.entries, allowed)
        if (response.entries.some((entry) => !entry.sources.some((s) => chunkSources.has(s))))
          throw new InvalidIdeaResponse(
            'Every new entry must cite a message from this chunk that is not marked contextOnly.'
          )
        if (response.conflicts.some((conflict) => !shown.has(conflict.earlier)))
          throw new InvalidIdeaResponse(
            'A conflict references an earlier decision id absent from the supplied ledger.'
          )
        requireSources(response.conflicts, chunkSources)
      }
    })
    conflicts.push(...result.conflicts)
    ledger = [...ledger, ...qualifyEntries(result.entries, originals)]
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
