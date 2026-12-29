import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConnectRuntime } from '../providers/RuntimeConnection.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { RuntimeConversation } from './RuntimeConversation.ts'

export interface RestrictedPrompt {
  projectId: string
  cwd: string
  target: ConversationModelTarget | null
  connect: ConnectRuntime
  prompt: string
  /** What is generated, as the start of an error message. */
  subject: string
  signal?: AbortSignal
}

/** Asks an agent that may only read one question and returns its answer. */
export async function runRestrictedPrompt(request: RestrictedPrompt): Promise<string> {
  const { projectId, cwd, target, connect, prompt, subject, signal } = request
  const generator = new RuntimeConversation(projectId, () => {}, undefined, target)
  const cancel = (): void => void generator.stop('user', `${subject} cancelled.`)
  const timer = setTimeout(() => void generator.stop('timeLimit', `${subject} timed out.`), 90_000)
  timer.unref()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    if (signal?.aborted) throw new UserFacingError(`${subject} cancelled.`)
    await generator.send({ prompt, cwd, connect, permission: 'restricted', singleTurn: true })
    await generator.whenFinished()
    const turn = generator.projection().turns.at(-1)
    if (turn?.status !== 'completed') throw new UserFacingError(turn?.error ?? `${subject} failed.`)
    return generator.finalAssistantText.trim()
  } finally {
    signal?.removeEventListener('abort', cancel)
    clearTimeout(timer)
    generator.dispose()
  }
}

/** Gives an operation a temporary file with evidence that is too long for a prompt. */
export async function withContextFile<T>(
  context: unknown,
  operation: (path: string) => Promise<T>
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-context-'))
  try {
    const path = join(directory, 'context.json')
    await writeFile(path, JSON.stringify(context, null, 2))
    return await operation(path)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
