import { randomUUID } from 'node:crypto'
import type {
  AgentRuntimeProcess,
  OpenThreadRequest
} from '../../src/main/providers/AgentRuntimeProcess.ts'
import { unknownThreadContext } from '../../src/main/conversations/CompactionPolicy.ts'
import type { ConnectRuntime } from '../../src/main/providers/RuntimeConnection.ts'

interface IdeaRuntime {
  connect: ConnectRuntime
  /** Every prompt that the runtime received, in order. */
  prompts: string[]
}

/** Answers a prompt with data to send as JSON, or throws the failure that the Turn reports. */
type IdeaReply = (prompt: string, thread: OpenThreadRequest) => unknown

interface IdeaRuntimeOptions {
  /** Reports a session that compacts by itself, as retrieval of evidence needs. */
  automaticCompaction?: boolean
}

/** An Agent Runtime in memory that completes every Turn with one agent message. */
export function startIdeaRuntime(
  reply: IdeaReply,
  { automaticCompaction }: IdeaRuntimeOptions = {}
): IdeaRuntime {
  const prompts: string[] = []
  const answer = (
    prompt: string,
    thread: OpenThreadRequest
  ): { text: string } | { failure: string } => {
    try {
      return { text: JSON.stringify(reply(prompt, thread)) }
    } catch (error) {
      return { failure: (error as Error).message }
    }
  }
  const connect: ConnectRuntime = async () => {
    const threadId = randomUUID()
    let opened: OpenThreadRequest
    let notify = (message: unknown): void => void message
    const process: Partial<AgentRuntimeProcess> = {
      running: true,
      onMessage: (listener) => {
        notify = listener
        return () => {}
      },
      openThread: async (request) => {
        opened = request
        return { id: threadId }
      },
      readContext: async () => ({
        ...unknownThreadContext,
        compaction: {
          ...unknownThreadContext.compaction,
          automatic: automaticCompaction ? 'supported' : 'unknown'
        }
      }),
      interruptTurn: async () => {},
      stop: async () => {},
      startTurn: async ({ input }) => {
        const turnId = randomUUID()
        const prompt = input.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('')
        prompts.push(prompt)
        const result = answer(prompt, opened)
        queueMicrotask(() => {
          if ('text' in result)
            notify({
              method: 'item/completed',
              params: { threadId, turnId, item: { id: 'answer', type: 'agentMessage', ...result } }
            })
          const error = 'failure' in result ? { message: result.failure } : null
          notify({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { id: turnId, status: error ? 'failed' : 'completed', error }
            }
          })
        })
        return { id: turnId, status: 'inProgress' }
      }
    }
    return { process: process as AgentRuntimeProcess }
  }
  return { connect, prompts }
}

/** The context at the end of a prompt. */
export function promptContext<Context>(prompt: string): Context {
  return JSON.parse(prompt.split('\nContext:\n')[1]) as Context
}
