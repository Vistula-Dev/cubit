import { type Idea, type IdeaSource } from '../../shared/ideas/ideas.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { draftInSections, requireSectionRoom } from './draftInSections.ts'
import { ideaPrompt, runIdeaPrompt, type IdeaGenerationInput } from './generateIdeaContent.ts'
import { retrieveSpecificationEvidence } from './retrieveSpecificationEvidence.ts'
import {
  draftingStage,
  narrativeOf,
  requireLabels,
  requirementText,
  stagedContentSchema,
  type DraftTask,
  type GeneratedContent
} from './specificationDraft.ts'
import {
  evidenceLabelIndex,
  extractSpecificationEvidence,
  withinContext,
  type SpecificationEvidence,
  type SpecificationEvidenceEntry
} from './specificationEvidence.ts'

/** Asks for the whole specification at once, from the complete Idea state and evidence. */
function draftPrompt(
  { task, instructions }: DraftTask,
  idea: Idea,
  ledger: SpecificationEvidenceEntry[]
): string {
  const current = idea.revisions.at(-1)?.content
  return ideaPrompt(
    stagedContentSchema,
    task,
    `${instructions} Use accepted ledger entries as evidence and describe unresolved entries and conflicts as open constraints. Keep the currentSpecification wording unless the evidence changes it. Preserve an existing requirement ID and its existing criterion IDs from currentRequirements as existingId when updating them. Cite the source labels from the ledger exactly.`,
    {
      title: idea.title,
      objective: idea.objective,
      findings: idea.findings.filter(({ status }) => status === 'adopted').map(({ text }) => text),
      questions: idea.questions.map(({ text, answer, blocking }) => ({ text, answer, blocking })),
      currentSpecification: current ? narrativeOf(current) : null,
      currentRequirements: current?.requirements.map(requirementText) ?? [],
      ledger
    }
  )
}

/** Drafts a specification from condensed evidence when the discussion is too large for one request. */
export async function draftFromEvidence(
  input: IdeaGenerationInput,
  draft: DraftTask,
  initialBudget: number
): Promise<GeneratedContent> {
  // Nothing is condensed for a draft that could not be written.
  requireSectionRoom(input.idea, draft, initialBudget)
  const retrieved = await retrieveSpecificationEvidence(input)
  const { value: evidence, budget: evidenceBudget } = retrieved
    ? { value: retrieved, budget: initialBudget }
    : await withinContext(initialBudget, (budget) => extractSpecificationEvidence(input, budget))
  const entries = [
    ...evidence.entries.filter(({ status }) => status === 'accepted'),
    ...evidence.entries.filter(({ status }) => status === 'unresolved')
  ]
  if (!entries.length)
    throw new UserFacingError(
      `${draftingStage}: The discussion contains no human decisions to specify yet. Confirm what should be built, then draft again.`
    )
  const ledger = { entries, sources: evidence.sources }
  const { value } = await withinContext(evidenceBudget, (budget) => {
    const prompt = draftPrompt(draft, input.idea, entries)
    return Buffer.byteLength(prompt) <= budget
      ? draftAtOnce(input, prompt, ledger)
      : draftInSections(input, draft, budget, ledger)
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
    stage: draftingStage,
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
