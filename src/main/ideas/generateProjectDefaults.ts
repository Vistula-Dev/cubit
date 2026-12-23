import { UserFacingError } from '../UserFacingError.ts'
import {
  ideaProjectDefaultsSchema,
  type IdeaProjectDefaults,
  type SpecificationRevision
} from '../../shared/ideas/ideas.ts'
import {
  exceedsIdeaDiscussionLimit,
  ideaDiscussionLimitLabel
} from '../../shared/ideas/ideaDiscussionSize.ts'
import {
  ideaContext,
  ideaPrompt,
  runIdeaPrompt,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import {
  extractSpecificationEvidence,
  fitPromptItems,
  fitPromptText,
  requireBudget,
  runDirectPrompt,
  specificationBudget
} from './specificationEvidence.ts'
import { promptTasks } from '../conversations/prompts/promptTasks.ts'

const task = promptTasks.projectDefaults
const stage = 'Project defaults'
const instructions =
  'Use the latest human decisions and adopted findings. If the human chose a Project name, use it; otherwise choose a short, descriptive noun phrase, never an imperative. The name need not match the Idea title. Write a terse, human-readable description, ideally one paragraph, covering the core product type, main programming language, key frameworks, and relevant platform characteristics. Skip secondary frameworks when unnecessary. Do not copy the Idea objective verbatim. Do not invent technical decisions that have not been made.'

function reviewedSpecificationPrompt(
  revision: SpecificationRevision,
  context: ReturnType<typeof ideaContext>,
  budget: number
): string {
  const build = (
    specification: string[],
    laterHumanMessages: string[],
    adoptedFindings: string[]
  ): string =>
    ideaPrompt(
      ideaProjectDefaultsSchema,
      task,
      `${instructions} Base the description on the reviewed specification. Apply later human corrections when they explicitly change a decision.`,
      { title: context.title, specification, laterHumanMessages, adoptedFindings }
    )
  const empty = build(['', '', '', ''], [], [])
  requireBudget(empty, budget, stage)
  const available = budget - Buffer.byteLength(empty)
  const { problem, intendedBehavior, requirements, constraints, nonGoals } = revision.content
  const fields = [
    `Problem: ${problem}`,
    `Intended behavior: ${intendedBehavior}`,
    `Constraints: ${constraints}`,
    `Non-goals: ${nonGoals}`
  ]
  const specification = fields.map((field) => fitPromptText(field, Math.floor(available / 8)))
  const laterHumanMessages = fitPromptItems(
    context.messages
      .filter(({ role, createdAt }) => role === 'user' && createdAt > revision.createdAt)
      .reverse()
      .map(({ text }) => fitPromptText(text, Math.floor(available / 4) - 2)),
    Math.floor(available / 4)
  ).reverse()
  const adoptedFindings = fitPromptItems(
    context.findings.filter(({ status }) => status === 'adopted').map(({ text }) => text),
    Math.floor(available / 8)
  )
  specification.push(
    ...fitPromptItems(
      requirements.map(({ text }) => text),
      budget - Buffer.byteLength(build(specification, laterHumanMessages, adoptedFindings)) - 1
    )
  )
  return build(specification, laterHumanMessages, adoptedFindings)
}

export async function generateProjectDefaults(
  input: IdeaGenerationInput
): Promise<IdeaProjectDefaults> {
  const context = ideaContext(input)
  const budget = specificationBudget(input)
  const reviewed = [...input.idea.revisions].reverse().find(({ reviewedAt }) => reviewedAt)
  if (reviewed) {
    const direct = await runDirectPrompt(input, ideaProjectDefaultsSchema, {
      prompt: reviewedSpecificationPrompt(reviewed, context, budget),
      stage,
      budget
    })
    if ('result' in direct) return direct.result
    return runIdeaPrompt(input, ideaProjectDefaultsSchema, {
      prompt: reviewedSpecificationPrompt(reviewed, context, direct.stagedBudget),
      stage,
      final: true
    })
  }
  if (!context.messages.length)
    throw new UserFacingError('Discuss your Idea before suggesting Project defaults.')
  const direct = await runDirectPrompt(input, ideaProjectDefaultsSchema, {
    prompt: ideaPrompt(ideaProjectDefaultsSchema, task, instructions, context),
    stage,
    budget
  })
  if ('result' in direct) return direct.result
  const stagedBudget = direct.stagedBudget
  if (exceedsIdeaDiscussionLimit(input.conversations))
    throw new UserFacingError(
      `The discussion exceeds the ${ideaDiscussionLimitLabel} limit for suggesting Project defaults.`
    )
  const build = (objective: string, findings: string[], ledger: string[]): string =>
    ideaPrompt(
      ideaProjectDefaultsSchema,
      task,
      `${instructions} Use the accepted evidence and adopted findings as the decisions made.`,
      { title: context.title, objective, findings, ledger }
    )
  const empty = build('', [], [])
  requireBudget(empty, stagedBudget, stage)
  const stateBudget = Math.floor((stagedBudget - Buffer.byteLength(empty)) / 4)
  const objective = fitPromptText(context.objective, stateBudget)
  const findings = fitPromptItems(
    context.findings.filter(({ status }) => status === 'adopted').map(({ text }) => text),
    stateBudget
  )
  const evidence = await extractSpecificationEvidence(input, stagedBudget)
  const ledger = fitPromptItems(
    evidence.entries.filter(({ status }) => status === 'accepted').map(({ text }) => text),
    stagedBudget - Buffer.byteLength(build(objective, findings, []))
  )
  return runIdeaPrompt(input, ideaProjectDefaultsSchema, {
    prompt: build(objective, findings, ledger),
    stage,
    final: true
  })
}
