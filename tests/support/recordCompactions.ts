import type { AgentRuntimeProcess } from '../../src/main/providers/AgentRuntimeProcess.ts'
import {
  compactionUpdatedSchema,
  type CompactionUpdated
} from '../../src/main/providers/threadContext.ts'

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
