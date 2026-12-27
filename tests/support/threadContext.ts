import type { AgentRuntimeProcess } from '../../src/main/providers/AgentRuntimeProcess.ts'
import {
  compactionUpdatedSchema,
  type CompactionUpdated
} from '../../src/main/providers/threadContext.ts'

export const measured = (tokens: number, quality = 'reported'): object => ({
  status: 'measured',
  tokens,
  quality
})

/** Runs one Turn to its end. */
export async function runTurn(
  runtime: AgentRuntimeProcess,
  request: { threadId: string; cwd: string; model?: string },
  text = 'Go'
): Promise<void> {
  const finished = new Promise<void>((resolve) => {
    const unsubscribe = runtime.onMessage((message) => {
      if ((message as { method: string }).method !== 'turn/completed') return
      unsubscribe()
      resolve()
    })
  })
  await runtime.startTurn({ ...request, input: [{ type: 'text', text }] })
  await finished
}

/** Collects what a runtime reports about its compactions. */
export function recordCompactions(
  runtime: Pick<AgentRuntimeProcess, 'onMessage'>
): CompactionUpdated['params'][] {
  const updates: CompactionUpdated['params'][] = []
  runtime.onMessage((message) => {
    const parsed = compactionUpdatedSchema.safeParse(message)
    if (parsed.success) updates.push(parsed.data.params)
  })
  return updates
}
