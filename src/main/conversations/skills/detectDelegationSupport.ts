import { z } from 'zod'
import type { AgentRuntimeProcess } from '../../providers/AgentRuntimeProcess.ts'

const featuresSchema = z.object({
  data: z.array(z.object({ name: z.string(), enabled: z.boolean(), stage: z.string() })),
  nextCursor: z.string().nullable().optional()
})

/** Whether agents of a runtime can start other agents, which some skills depend on. */
export async function detectDelegationSupport(process: AgentRuntimeProcess): Promise<boolean> {
  try {
    let cursor: string | undefined
    for (let page = 0; page < 10; page++) {
      const result = await process.request(
        'experimentalFeature/list',
        { limit: 100, ...(cursor ? { cursor } : {}) },
        featuresSchema,
        1500
      )
      if (
        result.data.some(
          ({ name, enabled, stage }) =>
            ['multi_agent', 'multi_agent_v2'].includes(name) && enabled && stage !== 'removed'
        )
      )
        return true
      if (!result.nextCursor) break
      cursor = result.nextCursor
    }
  } catch {
    // Older runtimes cannot attest to delegation support; keep dependent methods blocked.
  }
  return false
}
