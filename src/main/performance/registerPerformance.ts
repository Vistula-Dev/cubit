import { performanceRequestSchema, type PerformanceReply } from '../../shared/performance.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import type { PerformanceTracker } from './PerformanceTracker.ts'

export function registerPerformance(ipc: TrustedIpc, tracker: PerformanceTracker): void {
  ipc.handle('performance:request', (input): PerformanceReply => {
    const parsed = performanceRequestSchema.safeParse(input)
    if (!parsed.success)
      return { ok: false, error: 'Invalid performance request.', snapshot: tracker.snapshot() }
    const request = parsed.data
    switch (request.action) {
      case 'snapshot':
        return { ok: true, snapshot: tracker.snapshot() }
      case 'reset':
        tracker.reset()
        return { ok: true, snapshot: tracker.snapshot() }
      case 'reportRenderer':
        tracker.ingestRenderer(request.sample)
        return { ok: true, snapshot: tracker.snapshot() }
    }
  })
}
