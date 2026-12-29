import { randomUUID } from 'node:crypto'
import type { ConversationRecord } from '../../shared/conversations.ts'
import {
  ideaSchema,
  ideaSourceKey,
  type Idea,
  type IdeaRequest,
  type IdeaSource
} from '../../shared/ideas/ideas.ts'
import { specificationHasChanges } from '../../shared/ideas/specificationChanges.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { discussionRecords } from './ideaDiscussion.ts'
import { validateDiscussionSources } from './generateIdeaContent.ts'
import { specificationIsStale } from './specificationIsStale.ts'

/** Requests that edit one existing Idea and nothing else. */
export type IdeaEdit = Extract<
  IdeaRequest,
  {
    action:
      | 'edit'
      | 'archive'
      | 'attach'
      | 'propose'
      | 'decide'
      | 'addQuestion'
      | 'dismissQuestion'
      | 'dismissScopeProposal'
      | 'answer'
      | 'confirmAnswer'
      | 'dismissAnswer'
      | 'saveSpecification'
      | 'reviewSpecification'
  }
>
type Edit<Action extends IdeaEdit['action']> = Extract<IdeaEdit, { action: Action }>

/** The state after the user's edit of an Idea. Throws a reason for the user if it is refused. */
export function applyIdeaEdit(command: IdeaEdit, state: PersistedAppState): PersistedAppState {
  return changeIdea(state, command.ideaId, (idea) => {
    if (idea.archived && command.action !== 'archive')
      throw new UserFacingError('Reopen the Idea before editing it.')
    edit(command, idea, state)
  })
}

/** The state after a new discussion was added to an open Idea. */
export function addDiscussion(
  ideaId: string,
  discussion: ConversationRecord,
  state: PersistedAppState
): PersistedAppState {
  const changed = changeIdea(state, ideaId, (idea) => {
    if (idea.archived) throw new UserFacingError('Reopen the Idea before editing it.')
    idea.conversationIds.push(discussion.id)
  })
  return { ...changed, conversations: [...changed.conversations, discussion] }
}

function changeIdea(
  state: PersistedAppState,
  ideaId: string,
  change: (idea: Idea) => void
): PersistedAppState {
  const saved = state.ideas.find(({ id }) => id === ideaId)
  if (!saved) throw new UserFacingError('Idea was not found.')
  const idea = structuredClone(saved)
  change(idea)
  idea.updatedAt = new Date().toISOString()
  ideaSchema.parse(idea)
  return { ...state, ideas: state.ideas.map((other) => (other.id === idea.id ? idea : other)) }
}

function edit(command: IdeaEdit, idea: Idea, state: PersistedAppState): void {
  switch (command.action) {
    case 'edit':
      idea.title = command.title
      idea.objective = command.objective
      break
    case 'archive':
      idea.archived = command.archived
      break
    case 'attach':
      attachProject(command.projectId, idea, state)
      break
    case 'propose':
      validateEvidence(command.sources, idea, state)
      idea.findings.push({
        id: randomUUID(),
        text: command.text,
        sources: command.sources,
        status: 'proposed'
      })
      break
    case 'decide': {
      const finding = idea.findings.find(({ id }) => id === command.findingId)
      if (!finding) throw new UserFacingError('Finding was not found.')
      finding.status = command.status
      break
    }
    case 'addQuestion':
      idea.questions.push({
        id: randomUUID(),
        text: command.text,
        blocking: command.blocking,
        answer: null
      })
      break
    case 'dismissQuestion':
      idea.dismissedQuestions = [...new Set([...(idea.dismissedQuestions ?? []), command.text])]
      break
    case 'dismissScopeProposal':
      idea.scopeProposals = idea.scopeProposals?.filter(({ id }) => id !== command.proposalId)
      break
    case 'answer': {
      const question = questionToAnswer(command.questionId, idea)
      if (command.expectedAnswer !== undefined && question.answer !== command.expectedAnswer)
        throw new UserFacingError(
          'This question was answered in another window. Compare both answers before saving.'
        )
      if (command.sources?.length) {
        validateDiscussionSources(command.sources, discussionRecords(state, idea), 'user')
        question.answerSources = command.sources
      } else {
        delete question.answerSources
      }
      question.answer = command.answer
      break
    }
    case 'confirmAnswer': {
      const question = questionToAnswer(command.questionId, idea)
      if (question.answer)
        throw new UserFacingError(
          'This question was already answered. Refresh the discussion suggestions.'
        )
      validateDiscussionSources(command.sources, discussionRecords(state, idea), 'user')
      question.answer = command.answer
      question.answerSources = command.sources
      break
    }
    case 'dismissAnswer': {
      questionToAnswer(command.questionId, idea)
      validateDiscussionSources(command.sources, discussionRecords(state, idea), 'user')
      const existing = idea.dismissedAnswers ?? []
      const current = existing.find((entry) => entry.questionId === command.questionId)
      const merged = mergeUniqueSources([...(current?.sources ?? []), ...command.sources])
      idea.dismissedAnswers = current
        ? existing.map((entry) =>
            entry.questionId === command.questionId ? { ...entry, sources: merged } : entry
          )
        : [...existing, { questionId: command.questionId, sources: merged }]
      break
    }
    case 'saveSpecification':
      saveRevision(command, idea, state)
      break
    case 'reviewSpecification':
      reviewRevision(command.revisionId, idea)
      break
  }
}

function questionToAnswer(questionId: string, idea: Idea): Idea['questions'][number] {
  const question = idea.questions.find(({ id }) => id === questionId)
  if (!question) throw new UserFacingError('Question was not found.')
  return question
}

function mergeUniqueSources(list: IdeaSource[]): IdeaSource[] {
  const seen = new Set<string>()
  const unique: IdeaSource[] = []
  for (const source of list) {
    const key = ideaSourceKey(source)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(source)
  }
  return unique
}

function attachProject(projectId: string, idea: Idea, state: PersistedAppState): void {
  if (!state.projects.some(({ id }) => id === projectId))
    throw new UserFacingError('Project was not found.')
  if (idea.projectId === projectId) return
  const hasDerivedWork = state.workItems.some(
    (item) =>
      item.executionInput?.ideaId === idea.id ||
      item.sourceSpecification?.ideaId === idea.id ||
      (item.promotion && idea.conversationIds.includes(item.promotion.sourceConversationId))
  )
  if (hasDerivedWork)
    throw new UserFacingError(
      'This Idea has derived Work Items and cannot be reassociated with another Project.'
    )
  idea.projectId = projectId
}

function saveRevision(
  { baseRevisionId, content }: Edit<'saveSpecification'>,
  idea: Idea,
  state: PersistedAppState
): void {
  if ((idea.revisions.at(-1)?.id ?? null) !== baseRevisionId)
    throw new UserFacingError('The specification changed. Reload before saving your draft.')
  const ids = content.requirements.map(({ id }) => id)
  if (new Set(ids).size !== ids.length)
    throw new UserFacingError('Requirement identities must be unique.')
  const decisions = content.decisionIds.map((id) => {
    const finding = idea.findings.find(
      (finding) => finding.id === id && finding.status === 'adopted'
    )
    if (!finding)
      throw new UserFacingError('Specifications may reference only human-adopted decisions.')
    return { id: finding.id, text: finding.text, sources: finding.sources }
  })
  validateEvidence(
    [...content.sources, ...content.requirements.flatMap(({ sources }) => sources)],
    idea,
    state
  )
  if (!specificationHasChanges(content, idea, idea.revisions.at(-1)))
    throw new UserFacingError('No specification changes to save.')
  idea.revisions.push({
    id: randomUUID(),
    number: idea.revisions.length + 1,
    content,
    questions: structuredClone(idea.questions),
    decisions: structuredClone(decisions),
    createdAt: new Date().toISOString(),
    reviewedAt: null,
    ...(idea.generatedSpecification?.method ? { method: idea.generatedSpecification.method } : {})
  })
  delete idea.generatedSpecification
}

function reviewRevision(revisionId: string, idea: Idea): void {
  const revision = idea.revisions.at(-1)
  if (!revision || revision.id !== revisionId)
    throw new UserFacingError('The specification changed. Review the current revision.')
  if (specificationIsStale(revision, idea))
    throw new UserFacingError(
      'Questions or decisions changed. Save a new specification revision before reviewing.'
    )
  if (revision.questions.some((question) => question.blocking && !question.answer))
    throw new UserFacingError('Answer all blocking questions before reviewing the specification.')
  revision.reviewedAt ??= new Date().toISOString()
}

/** Refuses evidence that is not a completed message of this Idea. */
function validateEvidence(sources: IdeaSource[], idea: Idea, state: PersistedAppState): void {
  for (const source of sources) {
    const turn = discussionRecords(state, idea)
      .find(({ id }) => id === source.conversationId)
      ?.turns.find(({ id }) => id === source.turnId)
    if (turn?.status !== 'completed' || !turn.messages.some(({ id }) => id === source.messageId))
      throw new UserFacingError('Evidence must reference a completed message in this Idea.')
  }
}
