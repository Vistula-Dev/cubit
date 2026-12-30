import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { IdeaCriterion, IdeaRequirement } from '../../shared/ideas/ideaEvidence.ts'
import type { Idea, IdeaSource } from '../../shared/ideas/ideas.ts'
import { UserFacingError } from '../UserFacingError.ts'
import {
  ideaPrompt,
  InvalidIdeaResponse,
  runIdeaPrompt,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import { ideaRecords, type IdeaRecord } from './ideaRecords.ts'
import {
  draftingStage,
  labelSources,
  narrativeOf,
  requireLabels,
  requirementText,
  stagedContentSchema,
  type DraftTask,
  type GeneratedContent,
  type SpecificationNarrative
} from './specificationDraft.ts'
import {
  evidenceLabelIndex,
  fragments,
  jsonBytes,
  requireBudget,
  sourceKey,
  sourceLabels,
  type SpecificationEvidence,
  type SpecificationEvidenceEntry
} from './specificationEvidence.ts'

const sectionSchema = stagedContentSchema.extend({
  requirements: z
    .array(stagedContentSchema.shape.requirements.element.extend({ sources: labelSources }))
    .max(1000),
  removedRequirementIds: z.array(z.uuid()).max(1000).optional()
})
type Section = z.output<typeof sectionSchema>

type DraftedRequirement = Pick<IdeaRequirement, 'id' | 'text' | 'sources'> & {
  acceptanceCriteria: Array<Pick<IdeaCriterion, 'id' | 'text' | 'sources'>>
}
type EvidencePart = Array<(IdeaRecord | SpecificationEvidenceEntry) & { applied?: true }>

interface SectionContext {
  title: string
  draft: SpecificationNarrative
  currentRequirements: Array<ReturnType<typeof requirementText>>
  /** Whether later requests show further requirements for the same evidence. */
  moreRequirementsFollow: boolean
  evidence: EvidencePart
}

/** How the bytes left by the instructions are shared. Evidence gets what the others do not use. */
interface SectionRoom {
  total: number
  narrative: number
  requirements: number
}

const emptyNarrative: SpecificationNarrative = {
  problem: '',
  intendedBehavior: '',
  constraints: '',
  nonGoals: ''
}

function sectionPrompt(
  { task, instructions }: DraftTask,
  room: Pick<SectionRoom, 'narrative' | 'requirements'>,
  context: SectionContext
): string {
  return ideaPrompt(
    sectionSchema,
    task,
    `${instructions} The evidence does not fit in one request, so it arrives in parts and you extend one draft. The draft and currentRequirements already reflect earlier parts. Update them with every entry of this part. Return the complete new wording of problem, intendedBehavior, constraints and nonGoals without losing what earlier parts established; together they may take at most ${room.narrative} bytes. Return only requirements that you add or change, each complete with all of its acceptance criteria and at most ${room.requirements} bytes long; the others stay as they are. Use the ID of a requirement or criterion from currentRequirements as existingId when changing it. List a requirement in removedRequirementIds only if a human decision in this part withdraws it. If moreRequirementsFollow is true, only change or remove the requirements shown and add none, because the same evidence is then compared with the others. An entry marked applied already changed another requirement, so add no new requirement for it. Describe unresolved entries as open constraints. Long entries may continue as numbered parts. Cite source labels from this part exactly; every new requirement needs at least one, and content without a label belongs in the other fields.`,
    context
  )
}

function sectionRoom(title: string, task: DraftTask, budget: number): SectionRoom {
  const empty = sectionPrompt(
    task,
    { narrative: budget, requirements: budget },
    {
      title,
      draft: emptyNarrative,
      currentRequirements: [],
      moreRequirementsFollow: false,
      evidence: []
    }
  )
  requireBudget(empty, budget, draftingStage)
  const total = budget - Buffer.byteLength(empty)
  return { total, narrative: Math.floor(total / 4), requirements: Math.floor(total / 3) }
}

/** Fails if a single current requirement leaves too little room for evidence. */
export function requireSectionRoom(idea: Idea, task: DraftTask, budget: number): void {
  const room = sectionRoom(idea.title, task, budget)
  const requirements = idea.revisions.at(-1)?.content.requirements ?? []
  if (
    requirements.some((requirement) => jsonBytes(requirementText(requirement)) > room.requirements)
  )
    throw new UserFacingError(
      `${draftingStage}: A requirement in the current specification is too long to redraft within the model's request size. Select a model with a larger context.`
    )
}

/** Splits items into groups of a limited size. An item above the limit gets a group of its own. */
function groups<T>(items: readonly T[], limit: number, extraBytes = 0): T[][] {
  const result: T[][] = []
  let bytes = Infinity
  for (const item of items) {
    const size = jsonBytes(item) + 1 + extraBytes
    if (bytes + size > limit) {
      result.push([])
      bytes = 0
    }
    result.at(-1)!.push(item)
    bytes += size
  }
  return result
}

/** The specification while it grows with each part of the evidence. */
class SectionedDraft {
  narrative = emptyNarrative
  private readonly requirements: Map<string, DraftedRequirement>
  private readonly savedIds: ReadonlySet<string>
  private readonly evidenceSources: readonly IdeaSource[]
  private sources: IdeaSource[] = []

  constructor(saved: readonly IdeaRequirement[], evidenceSources: readonly IdeaSource[]) {
    const known = new Set(evidenceSources.map(sourceKey))
    // A saved requirement may cite a message that has since been rewound.
    const available = (sources: IdeaSource[]): IdeaSource[] =>
      sources.filter((source) => known.has(sourceKey(source)))
    this.evidenceSources = evidenceSources
    this.requirements = new Map(
      saved.map(({ id, text, acceptanceCriteria, sources }) => [
        id,
        {
          id,
          text,
          sources: available(sources),
          acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
            id: criterion.id,
            text: criterion.text,
            sources: available(criterion.sources)
          }))
        }
      ])
    )
    this.savedIds = new Set(
      saved.flatMap(({ id, acceptanceCriteria }) => [id, ...acceptanceCriteria.map((c) => c.id)])
    )
  }

  /** Every requirement, in groups that each fit in a request. */
  pages(limit: number): SectionContext['currentRequirements'][] {
    const pages = groups([...this.requirements.values()].map(requirementText), limit)
    return pages.length ? pages : [[]]
  }

  validate(section: Section, context: SectionContext, room: SectionRoom): void {
    requireLabels(section, new Set(context.evidence.flatMap(({ sources }) => sources ?? [])))
    if (jsonBytes(narrativeOf(section)) > room.narrative)
      throw new InvalidIdeaResponse(
        `problem, intendedBehavior, constraints and nonGoals exceed ${room.narrative} bytes together.`
      )
    const shown = new Map(context.currentRequirements.map((shown) => [shown.id, shown]))
    const changed = [
      ...section.requirements.flatMap(({ existingId }) => existingId ?? []),
      ...(section.removedRequirementIds ?? [])
    ]
    if (new Set(changed).size !== changed.length || changed.some((id) => !shown.has(id)))
      throw new InvalidIdeaResponse(
        'Each changed or removed requirement must be a different ID from currentRequirements.'
      )
    for (const { existingId, text, acceptanceCriteria, sources } of section.requirements) {
      if (!existingId && context.moreRequirementsFollow)
        throw new InvalidIdeaResponse('Add no requirements while moreRequirementsFollow is true.')
      if (!existingId && !sources.length)
        throw new InvalidIdeaResponse('Every new requirement must cite a source label.')
      const criteria = acceptanceCriteria.map((c) => ({
        id: c.existingId ?? randomUUID(),
        text: c.text
      }))
      if (
        jsonBytes(requirementText({ id: randomUUID(), text, acceptanceCriteria: criteria })) >
        room.requirements
      )
        throw new InvalidIdeaResponse(`A requirement exceeds ${room.requirements} bytes. Split it.`)
      const known = shown.get(existingId ?? '')?.acceptanceCriteria.map(({ id }) => id) ?? []
      const kept = acceptanceCriteria.flatMap((criterion) => criterion.existingId ?? [])
      if (new Set(kept).size !== kept.length || kept.some((id) => !known.includes(id)))
        throw new InvalidIdeaResponse(
          'Each criterion existingId must be a different criterion of the same requirement.'
        )
    }
  }

  apply(section: Section): void {
    this.narrative = narrativeOf(section)
    this.sources = this.cite(this.sources, section.sources)
    for (const id of section.removedRequirementIds ?? []) this.requirements.delete(id)
    for (const { existingId, text, acceptanceCriteria, sources } of section.requirements) {
      const previous = existingId ? this.requirements.get(existingId) : undefined
      const id = previous?.id ?? randomUUID()
      this.requirements.set(id, {
        id,
        text,
        sources: this.cite(previous?.sources, sources),
        acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
          id: criterion.existingId ?? randomUUID(),
          text: criterion.text,
          sources: this.cite(
            previous?.acceptanceCriteria.find((c) => c.id === criterion.existingId)?.sources,
            criterion.sources
          )
        }))
      })
    }
  }

  content(): GeneratedContent {
    if (!this.requirements.size)
      throw new UserFacingError(
        `${draftingStage}: The draft contains no requirements. Draft again.`
      )
    const existingId = (id: string): string | null => (this.savedIds.has(id) ? id : null)
    return {
      ...this.narrative,
      sources: this.sources,
      requirements: [...this.requirements.values()].map(
        ({ id, acceptanceCriteria, ...requirement }) => ({
          ...requirement,
          existingId: existingId(id),
          acceptanceCriteria: acceptanceCriteria.map(({ id: criterionId, ...criterion }) => ({
            ...criterion,
            existingId: existingId(criterionId)
          }))
        })
      )
    }
  }

  /** Adds sources without repeats, up to the 1000 that a specification can hold for one item. */
  private cite(earlier: IdeaSource[] = [], labels: string[]): IdeaSource[] {
    const added = labels.map((label) => this.evidenceSources[evidenceLabelIndex(label)])
    return [
      ...new Map([...earlier, ...added].map((source) => [sourceKey(source), source])).values()
    ].slice(0, 1000)
  }
}

/**
 * Extends a draft with one part of the evidence at a time and compares each part with every
 * requirement drafted so far. No evidence is shortened or left out.
 */
export async function draftInSections(
  input: IdeaGenerationInput,
  task: DraftTask,
  budget: number,
  { entries, sources }: SpecificationEvidence
): Promise<GeneratedContent> {
  const { idea } = input
  requireSectionRoom(idea, task, budget)
  const room = sectionRoom(idea.title, task, budget)
  const draft = new SectionedDraft(idea.revisions.at(-1)?.content.requirements ?? [], sources)
  const evidence: EvidencePart = fragments<IdeaRecord | SpecificationEvidenceEntry>([
    ...ideaRecords(idea, sourceLabels(sources)).filter(
      ({ status }) => !status || status === 'adopted'
    ),
    ...entries
  ])
  const parts = groups(
    evidence,
    room.total - room.narrative - room.requirements,
    // Any entry may be marked as applied later.
    ',"applied":true'.length
  )
  for (const part of parts) {
    const applied = new Set<string>()
    const pages = draft.pages(room.requirements)
    for (const [index, page] of pages.entries()) {
      const context: SectionContext = {
        title: idea.title,
        draft: draft.narrative,
        currentRequirements: page,
        moreRequirementsFollow: index < pages.length - 1,
        evidence: part.map((entry) =>
          entry.sources?.some((source) => applied.has(source)) ? { ...entry, applied: true } : entry
        )
      }
      const prompt = sectionPrompt(task, room, context)
      requireBudget(prompt, budget, draftingStage)
      const section = await runIdeaPrompt(input, sectionSchema, {
        prompt,
        stage: draftingStage,
        final: true,
        validate: (response) => draft.validate(response, context, room)
      })
      draft.apply(section)
      for (const requirement of section.requirements)
        for (const source of requirement.sources) applied.add(source)
    }
  }
  return draft.content()
}
