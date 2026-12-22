import { z } from 'zod'
import type { AgentRuntimeProcess } from '../../providers/AgentRuntimeProcess.ts'

const featuresSchema = z.object({
  data: z.array(z.object({ name: z.string(), enabled: z.boolean(), stage: z.string() })),
  nextCursor: z.string().nullable().optional()
})

export async function detectDelegationSupport(process: AgentRuntimeProcess): Promise<string[]> {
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
        return ['delegation']
      if (!result.nextCursor) break
      cursor = result.nextCursor
    }
  } catch {
    // Older runtimes cannot attest to delegation support; keep dependent methods blocked.
  }
  return []
}
