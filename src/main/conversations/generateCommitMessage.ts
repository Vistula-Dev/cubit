import { CodexConversation, type CodexConnection } from './CodexConversation.ts'
import type { ConversationModelTarget } from '../../shared/conversations.ts'

export async function generateCommitMessage(
  projectId: string,
  cwd: string,
  target: ConversationModelTarget,
  instructions: string,
  diff: string,
  connect: (signal: AbortSignal, target: ConversationModelTarget | null) => Promise<CodexConnection>
): Promise<string> {
  const generator = new CodexConversation(projectId, () => {}, undefined, target)
  const timer = setTimeout(
    () => void generator.stop('Commit message generation timed out.'),
    90_000
  )
  timer.unref()
  try {
    await generator.send(
      `Generate a Git commit message for the supplied changes. Read repository instructions about commit message format, including applicable AGENTS.md and CONTRIBUTING files. Project preferences take priority over repository format instructions. If neither specifies a format, use a short imperative title and add one terse body paragraph only if needed. Return ONLY the commit message, without Markdown fences. Do not change files, create commits, invoke external tools with side effects, or interact with remotes.\n\nProject commit instructions:\n${instructions || '(none)'}\n\nChanges:\n${diff}`,
      cwd,
      connect,
      undefined,
      undefined,
      { permission: 'restricted', ephemeral: true }
    )
    await generator.whenFinished()
    const turn = generator.projection().turns.at(-1)
    if (turn?.status !== 'completed')
      throw new Error(turn?.error ?? 'Commit message generation failed.')
    const message = generator.finalAssistantText.trim()
    if (!message || message.length > 10_000 || message.includes('\0'))
      throw new Error('The generated commit message is invalid.')
    return message
  } finally {
    clearTimeout(timer)
    generator.dispose()
  }
}
