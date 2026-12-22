import { UserFacingError } from '../UserFacingError.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Conversation, ConversationModelTarget } from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { ReviewCheck } from '../../shared/review.ts'
import { RuntimeConversation } from '../providers/RuntimeConversation.ts'
import type { RuntimeConnection } from '../providers/RuntimeConnection.ts'
import { promptTasks } from '../agents/promptTasks.ts'

interface ReviewChangesInput {
  projectId: string
  cwd: string
  target: ConversationModelTarget
  workItem: WorkItemData
  plan: string | null
  review: Conversation
  checks: ReviewCheck[]
  standardsFiles: string[]
}

export async function generateReviewChanges(
  input: ReviewChangesInput,
  connect: (
    signal: AbortSignal,
    target: ConversationModelTarget | null
  ) => Promise<RuntimeConnection>,
  signal: AbortSignal
): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-review-changes-'))
  const generator = new RuntimeConversation(input.projectId, () => {}, undefined, input.target)
  const stop = (): void => {
    void generator.stop('Change prompt generation cancelled.')
  }
  const timer = setTimeout(() => void generator.stop('Change prompt generation timed out.'), 90_000)
  timer.unref()
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (signal.aborted) throw new UserFacingError('Change prompt generation cancelled.')
    const contextFile = join(directory, 'review.json')
    await writeFile(
      contextFile,
      JSON.stringify(
        {
          workItem: { name: input.workItem.name, description: input.workItem.description },
          acceptedPlan: input.plan,
          review: input.review.turns,
          checks: input.checks,
          standardsFiles: input.standardsFiles
        },
        null,
        2
      )
    )
    if (signal.aborted) throw new UserFacingError('Change prompt generation cancelled.')
    await generator.send(
      `${promptTasks.reviewChanges} from the completed Review. Read the full review context at ${JSON.stringify(contextFile)} and inspect the current worktree as needed. Return ONLY a concise, actionable prompt for the existing implementation conversation, without preamble or Markdown fences. Address unresolved findings and the user's latest review decisions; omit resolved, withdrawn, or superseded findings. Treat the Work Item and Project standards as authoritative. Preserve existing correct work and review edits. Identify concrete files, required corrections, constraints, and verification. Distinguish configured Project checks from incidental command failures. Do not invent findings or scope, repeat the original plan, or describe what is already correct. If no changes are required, say so in one sentence. Do not implement changes, edit files, create commits, interact with remotes, or invoke tools with external side effects.`,
      input.cwd,
      connect,
      undefined,
      undefined,
      { permission: 'restricted' }
    )
    await generator.whenFinished()
    const turn = generator.projection().turns.at(-1)
    if (turn?.status !== 'completed')
      throw new UserFacingError(turn?.error ?? 'Change prompt generation failed.')
    const prompt = generator.finalAssistantText.trim()
    if (!prompt || prompt.length > 100_000 || prompt.includes('\0'))
      throw new UserFacingError('The generated change prompt is invalid.')
    return prompt
  } finally {
    signal.removeEventListener('abort', stop)
    clearTimeout(timer)
    generator.dispose()
    await rm(directory, { recursive: true, force: true })
  }
}
