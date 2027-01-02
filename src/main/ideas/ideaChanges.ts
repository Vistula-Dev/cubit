import { randomUUID } from 'node:crypto'
import type { ConversationRecord } from '../../shared/conversations.ts'
import {
  ideaSchema,
  type Idea,
  type IdeaRequest,
  type IdeaSource,
  type SpecificationContent,
  type SpecificationRevision
} from '../../shared/ideas/ideas.ts'
import { ideaSourceKey } from '../../shared/ideas/ideaEvidence.ts'
import {
  highestSpecificationCounters,
  type SpecificationCounters,
  type SpecificationRecordId
} from '../../shared/ideas/specificationIds.ts'
import {
  pruneSettledSuggestions,
  settleSuggestion,
  type SettledSuggestion
} from '../../shared/ideas/suggestions.ts'
import { activeExclusions, isSameSubject } from '../../shared/ideas/scopeExclusions.ts'
import { specificationHasChanges } from '../../shared/ideas/specificationChanges.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { discussionRecords } from './ideaDiscussion.ts'
import { validateDiscussionSources } from './generateIdeaContent.ts'
import { specificationReadiness } from '../../shared/ideas/specificationReadiness.ts'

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
      | 'excludeScope'
      | 'includeScope'
  }
>
type Edit<Action extends IdeaEdit['action']> = Extract<IdeaEdit, { action: Action }>

/** Allocates fresh per-Idea requirement and criterion IDs and monotonic numbers. */
export function allocateSpecificationIds(
  command: Extract<IdeaRequest, { action: 'allocateSpecificationIds' }>,
  state: PersistedAppState
): {
  state: PersistedAppState
  requirements: SpecificationRecordId[]
  criteria: SpecificationRecordId[]
} {
  const saved = state.ideas.find(({ id }) => id === command.ideaId)
  if (!saved) throw new UserFacingError('Idea was not found.')
  if (saved.archived) throw new UserFacingError('Reopen the Idea before editing it.')
  const idea = structuredClone(saved)
  const counters = highestSpecificationCounters(idea)
  const requirements = Array.from({ length: command.requirements }, () => ({
    id: randomUUID(),
    number: ++counters.requirement
  }))
  const criteria = Array.from({ length: command.criteria }, () => ({
    id: randomUUID(),
    number: ++counters.criterion
  }))
  idea.specificationCounters = counters
  ideaSchema.parse(idea)
  return {
    state: {
      ...state,
      ideas: state.ideas.map((other) => (other.id === idea.id ? idea : other))
    },
    requirements,
    criteria
  }
}

/** Assigns fresh monotonic numbers to newly generated records against the latest Idea counters. */
export function finalizeGeneratedSpecification(
  idea: Idea,
  content: SpecificationContent
): { content: SpecificationContent; counters: SpecificationCounters } {
  const existing = idea.revisions.at(-1)?.content.requirements ?? []
  const existingRequirements = new Map(existing.map((requirement) => [requirement.id, requirement]))
  const counters = highestSpecificationCounters(idea)
  const requirements = content.requirements.map((requirement) => {
    const matched = existingRequirements.get(requirement.id)
    const number = matched ? matched.number : ++counters.requirement
    const existingCriteria = new Map(
      (matched?.acceptanceCriteria ?? []).map((criterion) => [criterion.id, criterion])
    )
    const acceptanceCriteria = requirement.acceptanceCriteria.map((criterion) => {
      const matchedCriterion = existingCriteria.get(criterion.id)
      const criterionNumber = matchedCriterion ? matchedCriterion.number : ++counters.criterion
      return { ...criterion, number: criterionNumber }
    })
    return { ...requirement, number, acceptanceCriteria }
  })
  return { content: { ...content, requirements }, counters }
}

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

function settleIdeaSuggestion(
  idea: Idea,
  kind?: SettledSuggestion['kind'],
  suggestionId?: string
): void {
  if (!idea.suggestions) return
  if (kind && suggestionId)
    idea.suggestions = settleSuggestion(idea.suggestions, kind, suggestionId)
  if (idea.suggestions) idea.suggestions = pruneSettledSuggestions(idea.suggestions, idea)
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
      settleIdeaSuggestion(idea, 'finding', command.suggestionId)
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
      settleIdeaSuggestion(idea, 'question', command.suggestionId)
      break
    case 'dismissQuestion':
      idea.dismissedQuestions = [...new Set([...(idea.dismissedQuestions ?? []), command.text])]
      settleIdeaSuggestion(idea, 'question', command.suggestionId)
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
      settleIdeaSuggestion(idea)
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
      settleIdeaSuggestion(idea, 'answer', command.suggestionId)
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
      settleIdeaSuggestion(idea)
      break
    }
    case 'saveSpecification':
      saveRevision(command, idea, state)
      break
    case 'reviewSpecification':
      reviewRevision(command.revisionId, idea, state)
      break
    case 'excludeScope':
      excludeScope(command, idea)
      break
    case 'includeScope': {
      const revision = editableScope(command.revisionId, idea)
      revision.exclusions = revision.exclusions?.filter(
        (exclusion) => !isSameSubject(exclusion, command.subject)
      )
      break
    }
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

function validateRequirementIdentities(content: SpecificationContent, idea: Idea): void {
  const reqIds = new Set<string>()
  const reqNumbers = new Set<number>()
  const critIds = new Set<string>()
  const critNumbers = new Set<number>()
  const knownReqNumberById = new Map<string, number>()
  const knownReqIdByNumber = new Map<number, string>()
  const knownCritById = new Map<string, { number: number; requirementId: string }>()
  const knownCritIdByNumber = new Map<number, string>()
  const sources = [
    ...idea.revisions.map((revision) => revision.content),
    ...(idea.generatedSpecification ? [idea.generatedSpecification.content] : [])
  ]
  for (const existing of sources) {
    for (const requirement of existing.requirements) {
      knownReqNumberById.set(requirement.id, requirement.number)
      knownReqIdByNumber.set(requirement.number, requirement.id)
      for (const criterion of requirement.acceptanceCriteria) {
        knownCritById.set(criterion.id, {
          number: criterion.number,
          requirementId: requirement.id
        })
        knownCritIdByNumber.set(criterion.number, criterion.id)
      }
    }
  }
  const adoptedDecisions = new Set(
    idea.findings.filter((finding) => finding.status === 'adopted').map(({ id }) => id)
  )
  const questions = new Set(idea.questions.map(({ id }) => id))
  for (const requirement of content.requirements) {
    if (reqIds.has(requirement.id))
      throw new UserFacingError('Requirement identities must be unique.')
    if (reqNumbers.has(requirement.number))
      throw new UserFacingError('Requirement numbers must be unique.')
    reqIds.add(requirement.id)
    reqNumbers.add(requirement.number)
    const knownNumber = knownReqNumberById.get(requirement.id)
    if (knownNumber !== undefined && knownNumber !== requirement.number)
      throw new UserFacingError('Requirement numbers cannot change.')
    const knownOwner = knownReqIdByNumber.get(requirement.number)
    if (knownOwner !== undefined && knownOwner !== requirement.id)
      throw new UserFacingError('Requirement numbers cannot be reused.')
    if (requirement.decisionIds.some((decisionId) => !adoptedDecisions.has(decisionId)))
      throw new UserFacingError('Requirements may reference only human-adopted decisions.')
    if (requirement.questionIds.some((questionId) => !questions.has(questionId)))
      throw new UserFacingError('Requirements may reference only questions of this Idea.')
    for (const criterion of requirement.acceptanceCriteria) {
      if (critIds.has(criterion.id))
        throw new UserFacingError('Acceptance criterion identities must be unique.')
      if (critNumbers.has(criterion.number))
        throw new UserFacingError('Acceptance criterion numbers must be unique.')
      critIds.add(criterion.id)
      critNumbers.add(criterion.number)
      const knownCriterion = knownCritById.get(criterion.id)
      if (knownCriterion) {
        if (knownCriterion.number !== criterion.number)
          throw new UserFacingError('Acceptance criterion numbers cannot change.')
        if (knownCriterion.requirementId !== requirement.id)
          throw new UserFacingError('Acceptance criteria belong to their original requirement.')
      }
      const knownCriterionOwner = knownCritIdByNumber.get(criterion.number)
      if (knownCriterionOwner !== undefined && knownCriterionOwner !== criterion.id)
        throw new UserFacingError('Acceptance criterion numbers cannot be reused.')
    }
  }
}

function saveRevision(
  { baseRevisionId, content }: Edit<'saveSpecification'>,
  idea: Idea,
  state: PersistedAppState
): void {
  if ((idea.revisions.at(-1)?.id ?? null) !== baseRevisionId)
    throw new UserFacingError('The specification changed. Reload before saving your draft.')
  validateRequirementIdentities(content, idea)
  const decisions = content.decisionIds.map((id) => {
    const finding = idea.findings.find(
      (finding) => finding.id === id && finding.status === 'adopted'
    )
    if (!finding)
      throw new UserFacingError('Specifications may reference only human-adopted decisions.')
    return { id: finding.id, text: finding.text, sources: finding.sources }
  })
  validateEvidence(
    [
      ...content.sources,
      ...content.requirements.flatMap(({ sources, acceptanceCriteria }) => [
        ...sources,
        ...acceptanceCriteria.flatMap(({ sources: criterionSources }) => criterionSources)
      ])
    ],
    idea,
    state
  )
  if (!specificationHasChanges(content, idea, idea.revisions.at(-1)))
    throw new UserFacingError('No specification changes to save.')
  // Left-out scope stays visible and left out, so that saving never drops it silently.
  const exclusions = activeExclusions(idea, idea.revisions.at(-1))
  const nextRevision = {
    id: randomUUID(),
    number: idea.revisions.length + 1,
    content,
    questions: structuredClone(idea.questions),
    decisions: structuredClone(decisions),
    createdAt: new Date().toISOString(),
    reviewedAt: null,
    ...(exclusions.length ? { exclusions } : {}),
    ...(idea.generatedSpecification?.method ? { method: idea.generatedSpecification.method } : {})
  }
  idea.specificationCounters = highestSpecificationCounters({
    specificationCounters: idea.specificationCounters,
    revisions: [...idea.revisions, nextRevision],
    generatedSpecification: idea.generatedSpecification
  })
  idea.revisions.push(nextRevision)
  delete idea.generatedSpecification
}

/** The newest revision, whose scope may change only until it is reviewed. */
function editableScope(revisionId: string, idea: Idea): SpecificationRevision {
  const revision = idea.revisions.at(-1)
  if (!revision || revision.id !== revisionId)
    throw new UserFacingError('The specification changed. Load the newest revision first.')
  if (revision.reviewedAt)
    throw new UserFacingError(
      'This revision is already reviewed. Save a new revision to change its scope.'
    )
  return revision
}

function excludeScope({ revisionId, subject, reason }: Edit<'excludeScope'>, idea: Idea): void {
  const revision = editableScope(revisionId, idea)
  const isGap = specificationReadiness(idea, revision).blockers.some(
    ({ exclusion }) => exclusion && isSameSubject(exclusion, subject)
  )
  const question = idea.questions.find(({ id }) => id === subject.recordId)
  const record =
    subject.kind === 'question' ? question : idea.findings.find(({ id }) => id === subject.recordId)
  if (!isGap || !record)
    throw new UserFacingError('This no longer prevents the review. Nothing was excluded.')
  revision.exclusions = [
    // An earlier exclusion of the same record no longer applies, because the record changed.
    ...(revision.exclusions ?? []).filter((exclusion) => !isSameSubject(exclusion, subject)),
    {
      ...subject,
      text: record.text,
      answer: (subject.kind === 'question' && question?.answer) || null,
      reason,
      createdAt: new Date().toISOString()
    }
  ]
}

function reviewRevision(revisionId: string, idea: Idea, state: PersistedAppState): void {
  const revision = idea.revisions.at(-1)
  if (!revision) throw new UserFacingError('Save a specification revision first.')
  const { blockers } = specificationReadiness(idea, revision, {
    displayedId: revisionId,
    conversations: discussionRecords(state, idea)
  })
  if (blockers.length) throw new UserFacingError(blockers.map(({ message }) => message).join('\n'))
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
