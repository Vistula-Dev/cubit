import { createReader } from './reader.ts'
export const readCodexHistory = createReader('Codex', 'sessions', 3, (line) => {
  if (line.type !== 'session_meta' || !line.payload || typeof line.payload !== 'object') return
  const p = line.payload as Record<string, unknown>
  return {
    id: p.id ?? p.session_id,
    cwd: p.cwd,
    timestamp: p.timestamp ?? line.timestamp,
    own: p.originator === 'cubit'
  }
})
