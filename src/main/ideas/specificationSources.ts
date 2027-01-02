import type { ConversationRecord } from '../../shared/conversations.ts'
import { discussionProjectId } from '../../shared/ideas/discussionContext.ts'
import type { Idea, IdeaRequest, IdeaSource } from '../../shared/ideas/ideas.ts'
import {
  includedDiscussions,
  type SpecificationSource,
  type SpecificationSources
} from '../../shared/ideas/specificationSources.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { discussionMessages, ideaContext } from './generateIdeaContent.ts'
import { discussionRecords } from './ideaDiscussion.ts'

/** What a Specification is generated from. */
export interface SpecificationMaterial {
  /** The Idea without what only excluded discussions support. */
  idea: Idea
  records: ConversationRecord[]
}

/**
 * Takes the selected discussions of an Idea, and what stays in force without the others: adopted
 * decisions, answers and the current Specification. Their references to messages that are not
 * supplied are dropped, because a draft may cite only what its agent received.
 */
export function specificationMaterial(state: PersistedAppState, idea: Idea): SpecificationMaterial {
  const records = includedDiscussions(idea, discussionRecords(state, idea))
  const included = new Set(records.map(({ id }) => id))
  const supplied = (sources: IdeaSource[]): IdeaSource[] =>
    sources.filter(({ conversationId }) => included.has(conversationId))
  return {
    records,
    idea: {
      ...idea,
      findings: idea.findings
        .map((finding) => ({ ...finding, sources: supplied(finding.sources) }))
        .filter(({ status, sources }) => status === 'adopted' || sources.length > 0),
      questions: idea.questions.map((question) =>
        question.answerSources
          ? { ...question, answerSources: supplied(question.answerSources) }
          : question
      ),
      revisions: idea.revisions.map((revision) => ({
        ...revision,
        content: {
          ...revision.content,
          sources: supplied(revision.content.sources),
          requirements: revision.content.requirements.map((requirement) => ({
            ...requirement,
            sources: supplied(requirement.sources),
            acceptanceCriteria: requirement.acceptanceCriteria.map((criterion) => ({
              ...criterion,
              sources: supplied(criterion.sources)
            }))
          }))
        }
      }))
    }
  }
}

/** The discussions that a draft from these records uses. */
export function usedDiscussions(records: ConversationRecord[]): string[] {
  return records.filter((record) => discussionMessages([record]).length > 0).map(({ id }) => id)
}

/** Counts what a request would send now, from the same material as the request. */
export function specificationSources(state: PersistedAppState, idea: Idea): SpecificationSources {
  const material = specificationMaterial(state, idea)
  const { messages, findings, questions } = ideaContext({
    idea: material.idea,
    conversations: material.records
  })
  const included = new Set(material.records.map(({ id }) => id))
  return {
    discussions: discussionRecords(state, idea).map((record) =>
      describeDiscussion(idea, record, included.has(record.id))
    ),
    contributing: usedDiscussions(material.records).length,
    messages: messages.length,
    findings: findings.length,
    leftOutFindings: idea.findings.length - findings.length,
    decisions: findings.filter(({ status }) => status === 'adopted').length,
    openQuestions: questions.filter(({ answer }) => answer === null).length,
    revision: idea.revisions.at(-1)?.number ?? null
  }
}

function describeDiscussion(
  idea: Idea,
  record: ConversationRecord,
  included: boolean
): SpecificationSource {
  const messages = discussionMessages([record]).length
  const all = record.turns.reduce((total, turn) => total + turn.messages.length, 0)
  const elsewhere = record.turns.filter((turn) => readOtherProject(idea, record, turn))
  return {
    conversationId: record.id,
    included,
    messages,
    unfinished: all - messages,
    otherProject: discussionMessages([{ ...record, turns: elsewhere }]).length
  }
}

/** Whether a Turn is known to have read something else than the Project that the Idea has now. */
function readOtherProject(
  idea: Idea,
  discussion: ConversationRecord,
  { researchBaseline }: ConversationRecord['turns'][number]
): boolean {
  if (researchBaseline === undefined) return false
  if (researchBaseline) return researchBaseline.projectId !== idea.projectId
  // Nothing was read. That is the user's choice if the discussion leaves the Project out.
  return discussionProjectId(idea, discussion) !== null
}

/**
 * Includes or excludes a discussion. This changes nothing that was agreed in the Idea, so it does
 * not date it: a draft that is being generated stays valid and names the discussions it used.
 */
export function selectSpecificationSource(
  { ideaId, conversationId, included }: Extract<IdeaRequest, { action: 'selectSource' }>,
  state: PersistedAppState
): PersistedAppState {
  const idea = state.ideas.find(({ id }) => id === ideaId)
  if (!idea) throw new UserFacingError('Idea was not found.')
  if (idea.archived) throw new UserFacingError('Reopen the Idea before editing it.')
  if (!idea.conversationIds.includes(conversationId))
    throw new UserFacingError('Choose a Conversation belonging to this Idea.')
  const others = (idea.excludedConversationIds ?? []).filter((id) => id !== conversationId)
  const excludedConversationIds = included ? others : [...others, conversationId]
  return {
    ...state,
    ideas: state.ideas.map((other) =>
      other.id === ideaId ? { ...other, excludedConversationIds } : other
    )
  }
}
