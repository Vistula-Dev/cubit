import { createReader } from './reader.ts'
export const readClaudeCodeHistory = createReader('Claude Code', 'projects', 1, (line) => ({
  id: line.sessionId,
  cwd: line.cwd,
  timestamp: line.timestamp,
  own: line.entrypoint === 'cubit'
}))
