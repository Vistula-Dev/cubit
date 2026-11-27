import { ideaProjectDefaultsSchema, type IdeaProjectDefaults } from '../../shared/ideas.ts'
import {
  ideaContext,
  ideaPrompt,
  runIdeaPrompt,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import {
  extractSpecificationEvidence,
  requireBudget,
  specificationBudget
} from './specificationEvidence.ts'

const task = 'Suggest Project creation defaults'
const instructions =
  'Use the latest human decisions and adopted findings. If the human chose a Project name, use it; otherwise choose a short, descriptive noun phrase, never an imperative. The name need not match the Idea title. Write a terse, human-readable description, ideally one paragraph, covering the core product type, main programming language, key frameworks, and relevant platform characteristics. Skip secondary frameworks when unnecessary. Do not copy the Idea objective verbatim. Do not invent technical decisions that have not been made.'

export async function generateProjectDefaults(
  input: IdeaGenerationInput
): Promise<IdeaProjectDefaults> {
  const context = ideaContext(input)
  if (!context.messages.length)
    throw new Error('Discuss your Idea before suggesting Project defaults.')
  const budget = specificationBudget(input)
  const revision = input.idea.revisions.at(-1)
  const reviewedAndCurrent =
    revision?.reviewedAt &&
    context.messages.every((message) => message.createdAt <= revision.createdAt)
  const directContext = reviewedAndCurrent
    ? {
        title: context.title,
        objective: context.objective,
        findings: context.findings.filter((finding) => finding.status === 'adopted'),
        specification: {
          problem: revision.content.problem,
          intendedBehavior: revision.content.intendedBehavior,
          requirements: revision.content.requirements.map((requirement) => requirement.text),
          constraints: revision.content.constraints,
          nonGoals: revision.content.nonGoals
        },
        humanMessages: context.messages
          .filter((message) => message.role === 'user')
          .map((message) => message.text)
      }
    : context
  const prompt = ideaPrompt(ideaProjectDefaultsSchema, task, instructions, directContext)
  if (Buffer.byteLength(prompt) <= budget) {
    try {
      return await runIdeaPrompt(input, ideaProjectDefaultsSchema, prompt, 'Project defaults', true)
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !/context.{0,30}(?:length|limit|window|exceed)|(?:too many|maximum).{0,20}tokens|prompt.{0,20}too long/i.test(
          error.message
        )
      )
        throw error
    }
  }
  const evidence = await extractSpecificationEvidence(input, budget)
  const stagedPrompt = ideaPrompt(
    ideaProjectDefaultsSchema,
    task,
    `${instructions} Use accepted evidence and adopted findings; do not treat proposed, rejected or unresolved entries as decisions.`,
    {
      title: context.title,
      objective: context.objective,
      findings: context.findings.filter((finding) => finding.status === 'adopted'),
      ledger: evidence.entries
    }
  )
  requireBudget(stagedPrompt, budget, 'Project defaults')
  return runIdeaPrompt(input, ideaProjectDefaultsSchema, stagedPrompt, 'Project defaults', true)
}
