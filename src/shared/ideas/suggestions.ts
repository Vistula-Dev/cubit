import { z } from 'zod'
import { providerIdSchema, type ProviderId } from '../providers.ts'
import { ideaSourceKey, ideaSourceSchema, ideaText as text } from './ideaEvidence.ts'

const id = z.uuid()
type IdeaSource = z.infer<typeof ideaSourceSchema>
const sources = z.array(ideaSourceSchema).max(1000)

export const extractionModeSchema = z.enum(['incremental', 'full'])
export type ExtractionMode = z.infer<typeof extractionModeSchema>

const provenanceFields = {
  providerId: providerIdSchema,
  modelId: z.string().min(1).max(200),
  extractedAt: z.iso.datetime()
}

export const suggestionProvenanceSchema = z.object(provenanceFields).strict()
export type SuggestionProvenance = z.infer<typeof suggestionProvenanceSchema>

export const extractedFindingSuggestionSchema = z
  .object({ id: id.optional(), text, sources: sources.min(1) })
  .strict()
export const extractedQuestionSuggestionSchema = z
  .object({ id: id.optional(), text, blocking: z.boolean(), sources: sources.min(1) })
  .strict()
export const extractedAnswerSuggestionSchema = z
  .object({ id: id.optional(), questionId: id, answer: text, sources: sources.min(1) })
  .strict()

export const extractedDiscussionSuggestionsSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    objective: text,
    findings: z.array(extractedFindingSuggestionSchema).max(20),
    questions: z.array(extractedQuestionSuggestionSchema).max(20),
    answers: z.array(extractedAnswerSuggestionSchema).max(20)
  })
  .strict()
export type ExtractedDiscussionSuggestions = z.infer<typeof extractedDiscussionSuggestionsSchema>

export const suggestedFindingSchema = z
  .object({ id, ...provenanceFields, text, sources: sources.min(1) })
  .strict()
export type SuggestedFinding = z.infer<typeof suggestedFindingSchema>

export const suggestedQuestionSchema = z
  .object({ id, ...provenanceFields, text, blocking: z.boolean(), sources: sources.min(1) })
  .strict()
export type SuggestedQuestion = z.infer<typeof suggestedQuestionSchema>

export const suggestedAnswerSchema = z
  .object({ id, ...provenanceFields, questionId: id, answer: text, sources: sources.min(1) })
  .strict()
export type SuggestedAnswer = z.infer<typeof suggestedAnswerSchema>

export const settledSuggestionSchema = z
  .object({
    id,
    kind: z.enum(['finding', 'question', 'answer']),
    text,
    questionId: id.optional(),
    sources: sources.min(1)
  })
  .strict()
export type SettledSuggestion = z.infer<typeof settledSuggestionSchema>

export const ideaDiscussionSuggestionsSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    objective: text,
    findings: z.array(suggestedFindingSchema).max(1000),
    questions: z.array(suggestedQuestionSchema).max(1000),
    answers: z.array(suggestedAnswerSchema).max(1000),
    ...provenanceFields,
    analyzedMessageIds: z.array(id).max(100_000),
    analyzedIdeaUpdatedAt: z.iso.datetime().optional(),
    settled: z.array(settledSuggestionSchema).max(10_000).optional()
  })
  .strict()
export type IdeaDiscussionSuggestions = z.infer<typeof ideaDiscussionSuggestionsSchema>

interface ConversationLike {
  turns: ReadonlyArray<{
    status: string
    messages: ReadonlyArray<{ id: string }>
  }>
}

export interface SettledIdeaState {
  findings: ReadonlyArray<{ text: string }>
  questions: ReadonlyArray<{ id: string; text: string; answer: string | null }>
  dismissedQuestions?: ReadonlyArray<string>
  dismissedAnswers?: ReadonlyArray<{ questionId: string; sources: ReadonlyArray<IdeaSource> }>
}

export interface MergeDiscussionSuggestionsInput {
  previous?: IdeaDiscussionSuggestions
  incoming: ExtractedDiscussionSuggestions
  idea: SettledIdeaState
  analyzedMessageIds: ReadonlyArray<string>
  analyzedIdeaUpdatedAt?: string
  provenance: SuggestionProvenance
  mode: ExtractionMode
  newId?: () => string
}

interface MergeContext {
  idea: SettledIdeaState
  settled: ReadonlyArray<SettledSuggestion>
  provenance: SuggestionProvenance
  mode: ExtractionMode
  newId: () => string
}

function normalize(value: string): string {
  return value.trim()
}

function sourceId(source: IdeaSource): string {
  return `${source.conversationId}:${source.turnId}:${source.messageId}`
}

export function suggestionSourceKey(items: readonly IdeaSource[]): string {
  return [...new Set(items.map(sourceId))].sort().join(',')
}

export function mergeSuggestionSources(
  existing: readonly IdeaSource[],
  incoming: readonly IdeaSource[]
): IdeaSource[] {
  const seen = new Set<string>()
  const merged: IdeaSource[] = []
  for (const item of [...existing, ...incoming]) {
    const key = sourceId(item)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(item)
  }
  return merged
}

export function completedDiscussionMessageIds(
  conversations: ReadonlyArray<ConversationLike>
): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const conversation of conversations) {
    for (const turn of conversation.turns) {
      if (turn.status !== 'completed') continue
      for (const message of turn.messages) {
        if (seen.has(message.id)) continue
        seen.add(message.id)
        ids.push(message.id)
      }
    }
  }
  return ids
}

export function unanalyzedMessageCount(
  conversations: ReadonlyArray<ConversationLike>,
  suggestions?: Pick<IdeaDiscussionSuggestions, 'analyzedMessageIds'>
): number {
  const analyzed = new Set(suggestions?.analyzedMessageIds ?? [])
  return completedDiscussionMessageIds(conversations).filter(
    (messageId) => !analyzed.has(messageId)
  ).length
}

function isSettledFinding(
  candidate: { id?: string; text: string },
  idea: SettledIdeaState,
  settled: ReadonlyArray<SettledSuggestion>
): boolean {
  const normalized = normalize(candidate.text)
  if (idea.findings.some((finding) => normalize(finding.text) === normalized)) return true
  return settled.some(
    (entry) =>
      entry.kind === 'finding' &&
      ((candidate.id !== undefined && entry.id === candidate.id) ||
        normalize(entry.text) === normalized)
  )
}

function isSettledQuestion(
  candidate: { id?: string; text: string },
  idea: SettledIdeaState,
  settled: ReadonlyArray<SettledSuggestion>
): boolean {
  const normalized = normalize(candidate.text)
  if (idea.questions.some((question) => normalize(question.text) === normalized)) return true
  if (idea.dismissedQuestions?.some((text) => normalize(text) === normalized)) return true
  return settled.some(
    (entry) =>
      entry.kind === 'question' &&
      ((candidate.id !== undefined && entry.id === candidate.id) ||
        normalize(entry.text) === normalized)
  )
}

function isSettledAnswer(
  candidate: {
    id?: string
    questionId: string
    answer: string
    sources: ReadonlyArray<IdeaSource>
  },
  idea: SettledIdeaState,
  settled: ReadonlyArray<SettledSuggestion>
): boolean {
  const question = idea.questions.find((item) => item.id === candidate.questionId)
  if (!question || question.answer !== null) return true
  const dismissedKeys = new Set(
    (idea.dismissedAnswers ?? [])
      .filter((entry) => entry.questionId === candidate.questionId)
      .flatMap((entry) => entry.sources.map(ideaSourceKey))
  )
  if (
    dismissedKeys.size > 0 &&
    candidate.sources.every((source) => dismissedKeys.has(ideaSourceKey(source)))
  )
    return true
  const normalized = normalize(candidate.answer)
  return settled.some(
    (entry) =>
      entry.kind === 'answer' &&
      ((candidate.id !== undefined && entry.id === candidate.id) ||
        (entry.questionId === candidate.questionId && normalize(entry.text) === normalized))
  )
}

function findByIdOrText<Item extends { id: string; text: string; sources: IdeaSource[] }>(
  items: ReadonlyArray<Item>,
  candidate: { id?: string; text: string; sources: IdeaSource[] }
): number {
  if (candidate.id) {
    const byId = items.findIndex((item) => item.id === candidate.id)
    if (byId !== -1) return byId
  }
  const normalized = normalize(candidate.text)
  const candidateSources = suggestionSourceKey(candidate.sources)
  const byTextAndSource = items.findIndex(
    (item) =>
      normalize(item.text) === normalized && suggestionSourceKey(item.sources) === candidateSources
  )
  if (byTextAndSource !== -1) return byTextAndSource
  return items.findIndex((item) => normalize(item.text) === normalized)
}

function mergeList<
  Stored extends SuggestionProvenance & { id: string; sources: IdeaSource[] },
  Incoming extends { id?: string; sources: IdeaSource[] }
>(
  previous: ReadonlyArray<Stored>,
  incoming: ReadonlyArray<Incoming>,
  context: MergeContext,
  options: {
    isSettled: (candidate: Stored | Incoming) => boolean
    findMatch: (items: ReadonlyArray<Stored>, candidate: Incoming) => number
    create: (candidate: Incoming, id: string, sources: IdeaSource[]) => Stored
    update: (
      existing: Stored,
      candidate: Incoming,
      sources: IdeaSource[]
    ) => {
      item: Stored
      changed: boolean
    }
  }
): Stored[] {
  const merged = previous
    .filter((item) => !options.isSettled(item))
    .map((item) => ({ ...item, sources: [...item.sources] }))
  for (const candidate of incoming) {
    if (options.isSettled(candidate)) continue
    const index = options.findMatch(merged, candidate)
    if (index === -1) {
      merged.push(
        options.create(candidate, context.newId(), mergeSuggestionSources([], candidate.sources))
      )
      continue
    }
    const existing = merged[index]
    const nextSources = mergeSuggestionSources(existing.sources, candidate.sources)
    const { item, changed } = options.update(existing, candidate, nextSources)
    merged[index] = {
      ...item,
      ...(changed || nextSources.length !== existing.sources.length || context.mode === 'full'
        ? context.provenance
        : {})
    }
  }
  return merged
}

export function mergeDiscussionSuggestions({
  previous,
  incoming,
  idea,
  analyzedMessageIds,
  analyzedIdeaUpdatedAt,
  provenance,
  mode,
  newId = () => globalThis.crypto.randomUUID()
}: MergeDiscussionSuggestionsInput): IdeaDiscussionSuggestions {
  const settled = previous?.settled ?? []
  const context: MergeContext = { idea, settled, provenance, mode, newId }
  const mergedAnalyzedIds = [
    ...new Set([
      ...(mode === 'incremental' ? (previous?.analyzedMessageIds ?? []) : []),
      ...analyzedMessageIds
    ])
  ]
  return {
    title: incoming.title,
    objective: incoming.objective,
    findings: mergeList(previous?.findings ?? [], incoming.findings, context, {
      isSettled: (candidate) => isSettledFinding(candidate, idea, settled),
      findMatch: findByIdOrText,
      create: (candidate, id, sources) => ({ id, text: candidate.text, sources, ...provenance }),
      update: (existing, candidate, sources) => ({
        item: { ...existing, text: candidate.text, sources },
        changed: normalize(existing.text) !== normalize(candidate.text)
      })
    }),
    questions: mergeList(previous?.questions ?? [], incoming.questions, context, {
      isSettled: (candidate) => isSettledQuestion(candidate, idea, settled),
      findMatch: findByIdOrText,
      create: (candidate, id, sources) => ({
        id,
        text: candidate.text,
        blocking: candidate.blocking,
        sources,
        ...provenance
      }),
      update: (existing, candidate, sources) => ({
        item: { ...existing, text: candidate.text, blocking: candidate.blocking, sources },
        changed:
          normalize(existing.text) !== normalize(candidate.text) ||
          existing.blocking !== candidate.blocking
      })
    }),
    answers: mergeList(previous?.answers ?? [], incoming.answers, context, {
      isSettled: (candidate) => isSettledAnswer(candidate, idea, settled),
      findMatch: (items, candidate) =>
        items.findIndex(
          (item) =>
            (candidate.id !== undefined && item.id === candidate.id) ||
            item.questionId === candidate.questionId
        ),
      create: (candidate, id, sources) => ({
        id,
        questionId: candidate.questionId,
        answer: candidate.answer,
        sources,
        ...provenance
      }),
      update: (existing, candidate, sources) => ({
        item: { ...existing, answer: candidate.answer, sources },
        changed: normalize(existing.answer) !== normalize(candidate.answer)
      })
    }),
    ...provenance,
    analyzedMessageIds: mergedAnalyzedIds,
    ...(analyzedIdeaUpdatedAt ? { analyzedIdeaUpdatedAt } : {}),
    ...(settled.length ? { settled } : {})
  }
}

export function settleSuggestion(
  suggestions: IdeaDiscussionSuggestions | undefined,
  kind: SettledSuggestion['kind'],
  suggestionId: string
): IdeaDiscussionSuggestions | undefined {
  if (!suggestions) return suggestions
  const entry: SettledSuggestion | undefined =
    kind === 'finding'
      ? suggestions.findings
          .filter((item) => item.id === suggestionId)
          .map((item) => ({ id: item.id, kind, text: item.text, sources: item.sources }))[0]
      : kind === 'question'
        ? suggestions.questions
            .filter((item) => item.id === suggestionId)
            .map((item) => ({ id: item.id, kind, text: item.text, sources: item.sources }))[0]
        : suggestions.answers
            .filter((item) => item.id === suggestionId)
            .map((item) => ({
              id: item.id,
              kind,
              text: item.answer,
              questionId: item.questionId,
              sources: item.sources
            }))[0]
  if (!entry) return suggestions
  const settled = suggestions.settled?.some((item) => item.id === entry.id)
    ? suggestions.settled
    : [...(suggestions.settled ?? []), entry]
  return {
    ...suggestions,
    findings:
      kind === 'finding'
        ? suggestions.findings.filter((item) => item.id !== suggestionId)
        : suggestions.findings,
    questions:
      kind === 'question'
        ? suggestions.questions.filter((item) => item.id !== suggestionId)
        : suggestions.questions,
    answers:
      kind === 'answer'
        ? suggestions.answers.filter((item) => item.id !== suggestionId)
        : suggestions.answers,
    settled
  }
}

export function pruneSettledSuggestions(
  suggestions: IdeaDiscussionSuggestions,
  idea: SettledIdeaState
): IdeaDiscussionSuggestions {
  const settled = suggestions.settled ?? []
  return {
    ...suggestions,
    findings: suggestions.findings.filter((item) => !isSettledFinding(item, idea, settled)),
    questions: suggestions.questions.filter((item) => !isSettledQuestion(item, idea, settled)),
    answers: suggestions.answers.filter((item) => !isSettledAnswer(item, idea, settled))
  }
}

export function suggestionTargetDiffers(
  item: Pick<SuggestionProvenance, 'providerId' | 'modelId'>,
  target: { providerId: ProviderId; modelId: string } | null | undefined
): boolean {
  return Boolean(
    target && (item.providerId !== target.providerId || item.modelId !== target.modelId)
  )
}
