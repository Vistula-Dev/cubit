import type { ConversationModelTarget } from '../../shared/conversations.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'

/** A running Agent Runtime and the model choices to send with each request. */
export interface RuntimeConnection {
  process: AgentRuntimeProcess
  model?: string
  effort?: string
  modelProvider?: string
}

export type ConnectRuntime = (
  target: ConversationModelTarget | null,
  signal: AbortSignal
) => Promise<RuntimeConnection>
