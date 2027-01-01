import { z } from 'zod'
import type { Conversation, ConversationMessage } from '../../../../shared/conversations.ts'
import { ideaSourceSchema } from '../../../../shared/ideas/ideaEvidence.ts'
import type { Idea, IdeaSource } from '../../../../shared/ideas/ideas.ts'

export const questionAnswerDraftSchema = z
  .object({
    text: z.string().max(100_000),
    baseAnswer: z.string().max(100_000).nullable().optional(),
    sources: z.array(ideaSourceSchema).max(1000).optional()
  })
  .strict()

export type QuestionAnswerDraft = z.infer<typeof questionAnswerDraftSchema>

export const emptyQuestionAnswerDraft: QuestionAnswerDraft = { text: '' }

export interface AnswerEditorShortcuts {
  save: string
  leave: string
}

export const defaultAnswerShortcuts: AnswerEditorShortcuts = {
  save: 'Ctrl+Enter',
  leave: 'Escape'
}

export interface ShortcutKeyEvent {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing?: boolean
}

export function questionAnswerDraftKey(ideaId: string, questionId: string): string {
  return `idea:${ideaId}:question:${questionId}:answer`
}

export function hasQuestionAnswerDraft(
  draft: QuestionAnswerDraft,
  savedAnswer: string | null
): boolean {
  return draft.text.trim().length > 0 && draft.text !== (savedAnswer ?? '')
}

export function hasConcurrentAnswerConflict(
  draft: QuestionAnswerDraft,
  savedAnswer: string | null
): boolean {
  return (
    hasQuestionAnswerDraft(draft, savedAnswer) &&
    draft.baseAnswer !== undefined &&
    savedAnswer !== null &&
    savedAnswer !== draft.baseAnswer
  )
}

export function resolveDraftBaseAnswer(
  draft: QuestionAnswerDraft,
  savedAnswer: string | null
): string | null {
  return draft.baseAnswer !== undefined ? draft.baseAnswer : savedAnswer
}

export function flushOrClearDraft(
  draft: { clear: () => Promise<void>; flush: () => Promise<void> },
  text: string
): void {
  if (!text.trim()) void draft.clear()
  else void draft.flush()
}

export function findNextUnansweredQuestionId(
  questions: readonly Pick<Idea['questions'][number], 'id' | 'answer'>[],
  currentId: string
): string | null {
  const currentIndex = questions.findIndex((question) => question.id === currentId)
  if (currentIndex < 0) return questions.find((question) => !question.answer)?.id ?? null
  for (let offset = 1; offset < questions.length; offset++) {
    const candidate = questions[(currentIndex + offset) % questions.length]
    if (!candidate.answer) return candidate.id
  }
  return null
}

function normalizeShortcutKey(token: string): string {
  const lower = token.trim().toLowerCase()
  if (lower === 'esc') return 'escape'
  if (lower === 'return') return 'enter'
  return lower
}

/** Matches a keyboard event against a Cubit shortcut string such as `Ctrl+Enter` or `Escape`. */
export function matchesAnswerShortcut(
  event: ShortcutKeyEvent,
  shortcut: string,
  mac: boolean
): boolean {
  if (event.isComposing) return false
  const parts = shortcut
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
  if (!parts.length) return false

  let expectCtrl = false
  let expectMeta = false
  let expectAlt = false
  let expectShift = false
  let expectedKey: string | null = null

  for (const part of parts) {
    const token = part.toLowerCase()
    if (token === 'ctrl' || token === 'control' || token === 'mod') {
      if (mac) expectMeta = true
      else expectCtrl = true
    } else if (token === 'cmd' || token === 'command' || token === 'meta') {
      expectMeta = true
    } else if (token === 'alt' || token === 'option' || token === 'opt') {
      expectAlt = true
    } else if (token === 'shift') {
      expectShift = true
    } else {
      if (expectedKey !== null) return false
      expectedKey = normalizeShortcutKey(part)
    }
  }

  if (expectedKey === null) return false
  return (
    event.ctrlKey === expectCtrl &&
    event.metaKey === expectMeta &&
    event.altKey === expectAlt &&
    event.shiftKey === expectShift &&
    normalizeShortcutKey(event.key) === expectedKey
  )
}

export interface QuotedSourceMessage {
  source: IdeaSource
  conversationTitle: string
  content: string
}

export function findSourceMessage(
  { conversationId, turnId, messageId }: IdeaSource,
  conversations: readonly Conversation[]
): ConversationMessage | undefined {
  return conversations
    .find(({ id }) => id === conversationId)
    ?.turns.find(({ id }) => id === turnId)
    ?.messages.find(({ id }) => id === messageId)
}

export function quotedMessagesForSources(
  sources: readonly IdeaSource[],
  conversations: readonly Conversation[]
): QuotedSourceMessage[] {
  const quotes: QuotedSourceMessage[] = []
  for (const source of sources) {
    const conversation = conversations.find((record) => record.id === source.conversationId)
    const message = findSourceMessage(source, conversations)
    if (!message) continue
    quotes.push({
      source,
      conversationTitle: conversation?.title ?? 'Conversation',
      content: message.content
    })
  }
  return quotes
}
