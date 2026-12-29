import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  specificationContentSchema,
  type SpecificationContent,
  type Idea,
  type IdeaSource
} from '../../shared/ideas/ideas.ts'
import { ideaCriterionSchema, ideaRequirementSchema } from '../../shared/ideas/ideaEvidence.ts'
import { UserFacingError } from '../UserFacingError.ts'
import {
  ideaPrompt,
  InvalidIdeaResponse,
  runIdeaPrompt,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import { ideaRecords, sourceKey, sourceLabels } from './ideaRecords.ts'
import { retrieveSpecificationEvidence } from './retrieveSpecificationEvidence.ts'
import {
  evidenceLabelIndex,
  evidenceLabelSchema,
  extractSpecificationEvidence,
  fitPromptItems,
  fragments,
  jsonBytes,
  requireBudget,
  withinContext,
  type SpecificationEvidence,
  type SpecificationEvidenceEntry
} from './specificationEvidence.ts'

const generatedCriterionSchema = ideaCriterionSchema.omit({ id: true, number: true }).extend({
  existingId: z.uuid().nullable()
})
export const generatedContentSchema = specificationContentSchema
  .omit({ decisionIds: true })
  .extend({
    requirements: z
      .array(
        ideaRequirementSchema
          .omit({ id: true, number: true, decisionIds: true, questionIds: true })
          .extend({
            existingId: z.uuid().nullable(),
            acceptanceCriteria: z.array(generatedCriterionSchema).min(1).max(100),
            sources: ideaRequirementSchema.shape.sources.min(1)
          })
      )
      .min(1)
      .max(1000)
  })
const labelSources = z.array(evidenceLabelSchema).max(1000)
const stagedCriterionSchema = generatedCriterionSchema.extend({ sources: labelSources })
const stagedContentSchema = generatedContentSchema.extend({
  sources: labelSources,
  requirements: z
    .array(
      ideaRequirementSchema
        .omit({ id: true, number: true, sources: true, decisionIds: true, questionIds: true })
        .extend({
          existingId: z.uuid().nullable(),
          acceptanceCriteria: z.array(stagedCriterionSchema).min(1).max(100),
          sources: labelSources.min(1)
        })
    )
    .min(1)
    .max(1000)
})

type CurrentSpecificationNarrative = Pick<
  SpecificationContent,
  'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals'
>

interface StagedRequirementSummary {
  id: string
  number: number
  text: string
  acceptanceCriteria: Array<{ id: string; number: number; text: string }>
}

interface StagedSpecificationState {
  title: string
  objective: string
  findings: string[]
  questions: Pick<Idea['questions'][number], 'text' | 'answer' | 'blocking'>[]
  currentSpecification: CurrentSpecificationNarrative | null
  currentRequirements: StagedRequirementSummary[]
}

function emptyStagedState(title: string): StagedSpecificationState {
  return {
    title,
    objective: '',
    findings: [],
    questions: [],
    currentSpecification: null,
    currentRequirements: []
  }
}

/** The complete Idea state. Every current requirement and criterion keeps its ID. */
function stagedState(idea: Idea): StagedSpecificationState {
  const current = idea.revisions.at(-1)?.content
  return {
    title: idea.title,
    objective: idea.objective,
    findings: idea.findings.filter(({ status }) => status === 'adopted').map(({ text }) => text),
    questions: idea.questions.map(({ text, answer, blocking }) => ({ text, answer, blocking })),
    currentSpecification: current
      ? {
          problem: current.problem,
          intendedBehavior: current.intendedBehavior,
          constraints: current.constraints,
          nonGoals: current.nonGoals
        }
      : null,
    currentRequirements:
      current?.requirements.map(({ id, number, text, acceptanceCriteria }) => ({
        id,
        number,
        text,
        acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
          id: criterion.id,
          number: criterion.number,
          text: criterion.text
        }))
      })) ?? []
  }
}

const stage = 'Specification drafting'

export type GeneratedContent = z.output<typeof generatedContentSchema>

interface DraftTask {
  task: string
  instructions: string
}

function draftPrompt(
  { task, instructions }: DraftTask,
  state: StagedSpecificationState,
  ledger: SpecificationEvidenceEntry[]
): string {
  return ideaPrompt(
    stagedContentSchema,
    task,
    `${instructions} Use accepted ledger entries as evidence and describe unresolved entries and conflicts as open constraints. Keep the currentSpecification wording unless the evidence changes it. Preserve an existing requirement ID and its existing criterion IDs from currentRequirements as existingId when updating them. Cite the source labels from the ledger exactly.`,
    { ...state, ledger }
  )
}

/** Fails before any request if the current requirements leave too little room for evidence. */
function requireRoom(state: StagedSpecificationState, budget: number, draft: DraftTask): void {
  const empty = draftPrompt(draft, emptyStagedState(state.title), [])
  requireBudget(empty, budget, stage)
  if (jsonBytes(state.currentRequirements) > (budget - Buffer.byteLength(empty)) / 2)
    throw new UserFacingError(
      `${stage}: The current specification has too many requirements to redraft within the model's request size. Select a model with a larger context.`
    )
}

/** Drafts a specification from condensed evidence when the discussion is too large for one request. */
export async function draftFromEvidence(
  input: IdeaGenerationInput,
  draft: DraftTask,
  initialBudget: number
): Promise<GeneratedContent> {
  const state = stagedState(input.idea)
  requireRoom(state, initialBudget, draft)
  const retrieved = await retrieveSpecificationEvidence(input)
  const { value: evidence, budget: evidenceBudget } = retrieved
    ? { value: retrieved, budget: initialBudget }
    : await withinContext(initialBudget, (budget) => extractSpecificationEvidence(input, budget))
  const ledger = [
    ...evidence.entries.filter(({ status }) => status === 'accepted'),
    ...evidence.entries.filter(({ status }) => status === 'unresolved')
  ]
  if (!ledger.length)
    throw new UserFacingError(
      `${stage}: The discussion contains no human decisions to specify yet. Confirm what should be built, then draft again.`
    )
  const { value } = await withinContext(evidenceBudget, (budget) => {
    const prompt = draftPrompt(draft, state, ledger)
    if (Buffer.byteLength(prompt) <= budget)
      return draftAtOnce(input, prompt, { entries: ledger, sources: evidence.sources })
    requireRoom(state, budget, draft)
    return draftInSections(input, draft, budget, { entries: ledger, sources: evidence.sources })
  })
  return value
}

async function draftAtOnce(
  input: IdeaGenerationInput,
  prompt: string,
  { entries, sources }: SpecificationEvidence
): Promise<GeneratedContent> {
  const allowed = new Set(entries.flatMap((entry) => entry.sources))
  const staged = await runIdeaPrompt(input, stagedContentSchema, {
    prompt,
    stage,
    final: true,
    validate: (response) => requireLabels(response, allowed)
  })
  const source = (label: string): IdeaSource => sources[evidenceLabelIndex(label)]
  return {
    ...staged,
    sources: staged.sources.map(source),
    requirements: staged.requirements.map((requirement) => ({
      ...requirement,
      sources: requirement.sources.map(source),
      acceptanceCriteria: requirement.acceptanceCriteria.map((criterion) => ({
        ...criterion,
        sources: criterion.sources.map(source)
      }))
    }))
  }
}

function requireLabels(response: SectionResponse, allowed: ReadonlySet<string>): void {
  const labels = [
    ...response.sources,
    ...response.requirements.flatMap((r) => [
      ...r.sources,
      ...r.acceptanceCriteria.flatMap((c) => c.sources)
    ])
  ]
  if (labels.some((label) => !allowed.has(label)))
    throw new InvalidIdeaResponse(
      'You cited a message label absent from the evidence ledger. Cite only ledger labels.'
    )
}

const sectionSchema = stagedContentSchema.extend({
  requirements: z
    .array(stagedContentSchema.shape.requirements.element.extend({ sources: labelSources }))
    .max(1000),
  removedRequirementIds: z.array(z.uuid()).max(1000).optional()
})
type SectionResponse = z.output<typeof sectionSchema>

interface DraftedCriterion {
  id: string
  text: string
  sources: IdeaSource[]
}

interface DraftedRequirement {
  id: string
  text: string
  acceptanceCriteria: DraftedCriterion[]
  sources: IdeaSource[]
}

const sectionInstructions =
  'The evidence does not fit in one request, so it arrives in parts and you extend one draft. The draft and currentRequirements already reflect earlier parts. Update them with every entry of this part. Return the complete new wording of problem, intendedBehavior, constraints and nonGoals without losing what earlier parts established. Return only requirements that you add or change, each complete with all of its acceptance criteria; the others stay as they are. Use the ID of a requirement or criterion from currentRequirements as existingId when changing it. List a requirement in removedRequirementIds only if a human decision in this part withdraws it. Describe unresolved entries as open constraints. Long entries may continue as numbered parts. Cite source labels from this part exactly; every new requirement needs at least one, and content without a label belongs in the other fields.'

/** Extends a draft with one part of the evidence at a time. No entry is shortened or left out. */
async function draftInSections(
  input: IdeaGenerationInput,
  { task, instructions }: DraftTask,
  budget: number,
  { entries, sources }: SpecificationEvidence
): Promise<GeneratedContent> {
  const labels = sourceLabels(sources)
  const current = input.idea.revisions.at(-1)?.content.requirements ?? []
  const savedIds = new Set(
    current.flatMap(({ id, acceptanceCriteria }) => [id, ...acceptanceCriteria.map((c) => c.id)])
  )
  // A saved requirement may cite a message that has since been rewound.
  const available = (cited: IdeaSource[]): IdeaSource[] =>
    cited.filter((source) => labels.has(sourceKey(source)))
  const requirements = new Map<string, DraftedRequirement>(
    current.map(({ id, text, acceptanceCriteria, sources: cited }) => [
      id,
      {
        id,
        text,
        acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
          id: criterion.id,
          text: criterion.text,
          sources: available(criterion.sources)
        })),
        sources: available(cited)
      }
    ])
  )
  let draft: CurrentSpecificationNarrative = {
    problem: '',
    intendedBehavior: '',
    constraints: '',
    nonGoals: ''
  }
  let citedSources: IdeaSource[] = []
  const evidence = fragments([
    ...ideaRecords(input.idea, labels).filter(({ status }) => !status || status === 'adopted'),
    ...entries
  ])
  const build = (shown: object[], part: object[]): string =>
    ideaPrompt(sectionSchema, task, `${instructions} ${sectionInstructions}`, {
      title: input.idea.title,
      draft,
      currentRequirements: shown,
      evidence: part
    })
  const room = Math.max(0, budget - Buffer.byteLength(build([], [])))
  const draftLimit = Math.floor(room / 4)
  for (let next = 0; next < evidence.length;) {
    // Requirements that no longer fit stay in the draft, so only a later change to them is missed.
    const shown = fitPromptItems(
      [...requirements.values()].map(({ id, text, acceptanceCriteria }) => ({
        id,
        text,
        acceptanceCriteria: acceptanceCriteria.map((c) => ({ id: c.id, text: c.text }))
      })),
      Math.floor(room / 2)
    )
    requireBudget(build(shown, [evidence[next]]), budget, stage)
    const part: typeof evidence = []
    let remaining = budget - Buffer.byteLength(build(shown, []))
    for (; next < evidence.length; next++) {
      remaining -= jsonBytes(evidence[next]) + Number(part.length > 0)
      if (remaining < 0) break
      part.push(evidence[next])
    }
    const allowed = new Set(part.flatMap((entry) => entry.sources ?? []))
    const shownIds = new Set(shown.map(({ id }) => id))
    const response = await runIdeaPrompt(input, sectionSchema, {
      prompt: build(shown, part),
      stage,
      final: true,
      validate: (section) => {
        requireLabels(section, allowed)
        requireKnownIds(section, requirements, shownIds)
        const { problem, intendedBehavior, constraints, nonGoals } = section
        if (jsonBytes({ problem, intendedBehavior, constraints, nonGoals }) > draftLimit)
          throw new InvalidIdeaResponse(
            `problem, intendedBehavior, constraints and nonGoals exceed ${draftLimit} bytes together.`
          )
      }
    })
    const resolve = (cited: string[]): IdeaSource[] =>
      cited.map((label) => sources[evidenceLabelIndex(label)])
    const { problem, intendedBehavior, constraints, nonGoals } = response
    draft = { problem, intendedBehavior, constraints, nonGoals }
    citedSources = mergeSources(citedSources, resolve(response.sources))
    for (const id of response.removedRequirementIds ?? []) requirements.delete(id)
    for (const { existingId, text, acceptanceCriteria, sources: cited } of response.requirements) {
      const previous = existingId ? requirements.get(existingId) : undefined
      const id = previous?.id ?? randomUUID()
      requirements.set(id, {
        id,
        text,
        acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
          id: criterion.existingId ?? randomUUID(),
          text: criterion.text,
          sources: mergeSources(
            previous?.acceptanceCriteria.find((c) => c.id === criterion.existingId)?.sources ?? [],
            resolve(criterion.sources)
          )
        })),
        sources: mergeSources(previous?.sources ?? [], resolve(cited))
      })
    }
  }
  if (!requirements.size)
    throw new UserFacingError(`${stage}: The draft contains no requirements. Draft again.`)
  const existingId = (id: string): string | null => (savedIds.has(id) ? id : null)
  return {
    ...draft,
    sources: citedSources,
    requirements: [...requirements.values()].map(({ id, acceptanceCriteria, ...requirement }) => ({
      ...requirement,
      existingId: existingId(id),
      acceptanceCriteria: acceptanceCriteria.map(({ id: criterionId, ...criterion }) => ({
        ...criterion,
        existingId: existingId(criterionId)
      }))
    }))
  }
}

function requireKnownIds(
  { requirements, removedRequirementIds = [] }: SectionResponse,
  drafted: ReadonlyMap<string, DraftedRequirement>,
  shown: ReadonlySet<string>
): void {
  const changed = [
    ...requirements.flatMap(({ existingId }) => existingId ?? []),
    ...removedRequirementIds
  ]
  if (new Set(changed).size !== changed.length || changed.some((id) => !shown.has(id)))
    throw new InvalidIdeaResponse(
      'Each changed or removed requirement must be a different ID from currentRequirements.'
    )
  for (const { existingId, acceptanceCriteria, sources } of requirements) {
    if (!existingId && !sources.length)
      throw new InvalidIdeaResponse('Every new requirement must cite a source label.')
    const known = drafted.get(existingId ?? '')?.acceptanceCriteria.map(({ id }) => id) ?? []
    const criteria = acceptanceCriteria.flatMap((criterion) => criterion.existingId ?? [])
    if (new Set(criteria).size !== criteria.length || criteria.some((id) => !known.includes(id)))
      throw new InvalidIdeaResponse(
        'Each criterion existingId must be a different criterion of the same requirement.'
      )
  }
}

/** Combines sources without repeats, up to the 1000 that a specification can hold for one item. */
function mergeSources(earlier: IdeaSource[], added: IdeaSource[]): IdeaSource[] {
  return [
    ...new Map([...earlier, ...added].map((source) => [sourceKey(source), source])).values()
  ].slice(0, 1000)
}
