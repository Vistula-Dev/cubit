import type { Conversation } from '../../../shared/conversations.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { ReviewCheck } from '../../../shared/workItems/review.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import { promptTasks } from '../prompts/promptTasks.ts'
import {
  runRestrictedPrompt,
  withContextFile,
  type RestrictedPrompt
} from '../runRestrictedPrompt.ts'

interface ReviewEvidence {
  workItem: WorkItemData
  plan: string | null
  review: Conversation
  checks: ReviewCheck[]
  pullRequestConflict?: boolean
  standardsFiles: string[]
}

/** Writes the prompt that asks the implementation for the changes a Review requires. */
export async function generateReviewChanges(
  agent: Omit<RestrictedPrompt, 'prompt' | 'subject'>,
  { workItem, plan, review, checks, pullRequestConflict = false, standardsFiles }: ReviewEvidence
): Promise<string> {
  const evidence = {
    workItem: { name: workItem.name, description: workItem.description },
    acceptedPlan: plan,
    review: review.turns,
    checks,
    pullRequestConflict,
    standardsFiles
  }
  const prompt = await withContextFile(evidence, (contextFile) =>
    runRestrictedPrompt({
      ...agent,
      subject: 'Change prompt generation',
      prompt: `${promptTasks.reviewChanges} from the completed Review. Read the full review context at ${JSON.stringify(contextFile)} and inspect the current worktree as needed. Return ONLY a concise, actionable prompt for the existing implementation conversation, without preamble or Markdown fences. Address unresolved findings, failed configured checks, pull request merge conflicts, and the user's latest review decisions; omit resolved, withdrawn, or superseded findings. Treat the Work Item and Project standards as authoritative. Preserve existing correct work and review edits. Identify concrete files, required corrections, constraints, and verification. Distinguish configured Project checks from incidental command failures. Do not invent findings or scope, repeat the original plan, or describe what is already correct. If no changes are required, say so in one sentence. Do not implement changes, edit files, create commits, interact with remotes, or invoke tools with external side effects.`
    })
  )
  if (!prompt || prompt.length > 100_000 || prompt.includes('\0'))
    throw new UserFacingError('The generated change prompt is invalid.')
  return prompt
}
