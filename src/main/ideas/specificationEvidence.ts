import { UserFacingError } from '../UserFacingError.ts'
import { z } from 'zod'
import {
  discussionMessages,
  ideaPromptRetryReserveBytes,
  ideaPromptStart,
  IdeaRequestError,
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

export function sourceKey({ conversationId, turnId, messageId }: IdeaSource): string {
  return `${conversationId}/${turnId}/${messageId}`
}

/** The label of each source by its key, in the order of the sources. */
export function sourceLabels(sources: readonly IdeaSource[]): Map<string, string> {
  return new Map(sources.map((source, index) => [sourceKey(source), `S${index + 1}`]))
}

export const evidenceEntrySchema = z
  .object({
    text: z.string().min(1).max(2000),
    status: z.enum(['accepted', 'proposed', 'rejected', 'unresolved']),
    sources: z.array(evidenceLabelSchema).min(1).max(100)
  })
  .strict()
const ledgerSchema = z
  .object({
    entries: z.array(evidenceEntrySchema).max(1000),
    conflicts: z
      .array(
        z
          .object({
            earlier: z.number().int().positive(),
            text: z.string().min(1).max(2000),
            sources: evidenceEntrySchema.shape.sources
          })
          .strict()
      )
      .max(1000)
  })
  .strict()
export type SpecificationEvidenceEntry = z.infer<typeof evidenceEntrySchema>
type Conflict = z.infer<typeof ledgerSchema>['conflicts'][number]
type LedgerViewEntry = SpecificationEvidenceEntry & { id: number }
export interface SpecificationEvidence {
  entries: SpecificationEvidenceEntry[]
  sources: IdeaSource[]
}

const bytesPerToken = 3
// Used when the provider does not report a context size. A rejected request is retried at half of it.
const unknownContextRequestBytes = 90_000
// Upper bound for a model with a known, larger context. A saved message holds 1,000,000 characters
// and Codex accepts about as many in one Turn, so this leaves room for escaping and skills.
const maxRequestBytes = 500_000
// Below this, the instructions and response schema leave too little room for evidence.
const minRequestBytes = 8_000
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

function isContextOverflow(error: unknown): boolean {
  return error instanceof IdeaRequestError && error.kind === 'context_overflow'
}

/** Runs an operation again with half the request size while the provider rejects its requests as too large. */
export async function withinContext<T>(
  budget: number,
  operation: (budget: number) => Promise<T>
): Promise<{ value: T; budget: number }> {
  for (; ; budget = Math.floor(budget / 2)) {
    try {
      return { value: await operation(budget), budget }
    } catch (error) {
      if (!isContextOverflow(error) || budget / 2 < minRequestBytes) throw error
    }
  }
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

/** Splits long texts into numbered parts that together hold all of the text. */
export function fragments<T extends { text: string }>(
  items: readonly T[]
): Array<T & { part?: number; parts?: number }> {
  return items.flatMap((item) => {
    const chars = Array.from(item.text)
    if (!chars.length) return [item]
    const parts = Math.ceil(chars.length / fragmentChars)
    return Array.from({ length: parts }, (_, index) => ({
      ...item,
      text: chars.slice(index * fragmentChars, (index + 1) * fragmentChars).join(''),
      part: index + 1,
      parts
    }))
  })
}

export function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value))
}

/** Fits items in the additional bytes available beyond an empty JSON array. */
export function fitPromptItems<T>(
  items: readonly T[],
  availableBytes: number,
  measure: (item: T) => number = jsonBytes
): T[] {
  const chosen: T[] = []
  for (const item of items) {
    const bytes = measure(item) + (chosen.length ? 1 : 0)
    if (bytes > availableBytes) continue
    chosen.push(item)
    availableBytes -= bytes
  }
  return chosen
}

/** Fits a text prefix without splitting a Unicode code point or undercounting JSON escapes. */
export function fitPromptText(text: string, availableBytes: number): string {
  let end = 0
  for (const character of text) {
    availableBytes -= jsonCharacterBytes(character.codePointAt(0)!)
    if (availableBytes < 0) break
    end += character.length
  }
  return text.slice(0, end)
}

/** The UTF-8 bytes of a code point inside a JSON string. */
function jsonCharacterBytes(code: number): number {
  // Quotes, backslashes and \b \t \n \f \r have short escapes; other controls and lone surrogates are \uXXXX.
  if (code === 0x22 || code === 0x5c) return 2
  if (code < 0x20) return code >= 0x08 && code <= 0x0d && code !== 0x0b ? 2 : 6
  if (code < 0x80) return 1
  if (code < 0x800) return 2
  if (code >= 0xd800 && code <= 0xdfff) return 6
  return code < 0x10000 ? 3 : 4
}

/** Selects the ledger entries shown to a chunk: decisions before rejections, newest first. */
function ledgerView(ledger: Map<LedgerViewEntry, number>, limit: number): LedgerViewEntry[] {
  const indexed = [...ledger.keys()].reverse()
  return fitPromptItems(
    [
      ...indexed.filter((entry) => entry.status !== 'rejected'),
      ...indexed.filter((entry) => entry.status === 'rejected')
    ],
    limit,
    (entry) => ledger.get(entry)!
  ).sort((a, b) => a.id - b.id)
}

function requireSources(entries: Array<{ sources: string[] }>, allowed: Set<string>): void {
  if (entries.some((entry) => entry.sources.some((source) => !allowed.has(source))))
    throw new InvalidIdeaResponse(
      'You cited a message label outside the evidence supplied to this request. Cite only supplied labels.'
    )
}

/** Only a human message can make a statement accepted. */
export function qualifyEntries(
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

/** Reads the discussion in chunks, each in a request of its own. */
export async function extractSpecificationEvidence(
  input: IdeaGenerationInput,
  budget: number
): Promise<SpecificationEvidence> {
  const originals = discussionMessages(input.conversations)
  if (!originals.length)
    throw new UserFacingError('Discuss your Idea before drafting a specification.')
  const labels = sourceLabels(originals.map(({ source }) => source))
  const label = ({ source }: DiscussionMessage): string => labels.get(sourceKey(source))!
  const labelled = (message: DiscussionMessage): object => ({ ...message, source: label(message) })
  const start = ideaPromptStart(ledgerSchema, 'Update decision evidence', extractionInstructions)
  const build = (view: LedgerViewEntry[], messages: DiscussionMessage[]): string =>
    `${start}${JSON.stringify({ ledger: view, messages: messages.map(labelled) })}`
  const emptyBytes = Buffer.byteLength(build([], []))
  const parts = fragments(originals)
  const ledger: SpecificationEvidenceEntry[] = []
  /** The ledger as shown to the provider, with the size of each entry. */
  const shownLedger = new Map<LedgerViewEntry, number>()
  const conflicts: Conflict[] = []
  let next = 0
  for (let chunk = 1; next < parts.length; chunk++) {
    const stage = `Evidence extraction, chunk ${chunk}`
    const view = ledgerView(shownLedger, Math.floor((budget - emptyBytes) / 2))
    requireBudget(build(view, [parts[next]]), budget, stage)
    const messages: DiscussionMessage[] = []
    let remaining = budget - Buffer.byteLength(build(view, []))
    const add = (message: DiscussionMessage, reserved = 0): boolean => {
      const bytes = jsonBytes(labelled(message)) + (messages.length ? 1 : 0)
      if (bytes + reserved > remaining) return false
      messages.push(message)
      remaining -= bytes
      return true
    }
    const previous = parts[next - 1]
    // The repeated message is left out if the next one would not fit after it and a comma.
    if (previous?.role === 'assistant' && parts[next].role === 'user')
      add({ ...previous, contextOnly: true }, jsonBytes(labelled(parts[next])) + 1)
    while (next < parts.length && add(parts[next])) next++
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
    for (const entry of qualifyEntries(result.entries, originals)) {
      ledger.push(entry)
      const shownEntry = { id: ledger.length, ...entry }
      shownLedger.set(shownEntry, jsonBytes(shownEntry))
    }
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
