import { removeAgentCredits } from '../../repository/removeAgentCredits.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import { promptTasks } from '../prompts/promptTasks.ts'
import { runRestrictedPrompt, type RestrictedPrompt } from '../runRestrictedPrompt.ts'

export async function generateCommitMessage(
  agent: Omit<RestrictedPrompt, 'prompt' | 'subject'>,
  instructions: string,
  diff: string,
  removeCredits: boolean
): Promise<string> {
  const generated = await runRestrictedPrompt({
    ...agent,
    subject: 'Commit message generation',
    prompt: `${promptTasks.commitMessage} for the supplied changes. Read repository instructions about commit message format, including applicable AGENTS.md and CONTRIBUTING files. Project preferences take priority over repository format instructions. If neither specifies a format, use a short imperative title and add one terse body paragraph only if needed. Return ONLY the commit message, without Markdown fences. Do not change files, create commits, invoke external tools with side effects, or interact with remotes.\n\nProject commit instructions:\n${instructions || '(none)'}\n\nChanges:\n${diff}`
  })
  const message = removeCredits ? removeAgentCredits(generated) : generated
  if (!message || message.length > 10_000 || message.includes('\0'))
    throw new UserFacingError('The generated commit message is invalid.')
  return message
}
