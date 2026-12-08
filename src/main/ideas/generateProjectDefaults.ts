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
  runDirectPrompt,
  specificationBudget
} from './specificationEvidence.ts'
import {
  exceedsIdeaDiscussionLimit,
  ideaDiscussionLimitLabel
} from '../../shared/ideaDiscussionSize.ts'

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
  const direct = await runDirectPrompt(
    input,
    ideaProjectDefaultsSchema,
    ideaPrompt(ideaProjectDefaultsSchema, task, instructions, directContext),
    budget,
    'Project defaults'
  )
  if (direct) return direct
  if (exceedsIdeaDiscussionLimit(input.conversations))
    throw new Error(
      `The discussion exceeds the ${ideaDiscussionLimitLabel} limit for suggesting Project defaults.`
    )
  const evidence = await extractSpecificationEvidence(input, budget)
  const stagedPrompt = ideaPrompt(
    ideaProjectDefaultsSchema,
    task,
    `${instructions} Use the accepted evidence and adopted findings as the decisions made.`,
    {
      title: context.title,
      objective: context.objective,
      findings: context.findings
        .filter((finding) => finding.status === 'adopted')
        .map(({ text }) => text),
      ledger: evidence.entries.filter((entry) => entry.status === 'accepted')
    }
  )
  requireBudget(stagedPrompt, budget, 'Project defaults')
  return runIdeaPrompt(input, ideaProjectDefaultsSchema, stagedPrompt, 'Project defaults', true)
}
