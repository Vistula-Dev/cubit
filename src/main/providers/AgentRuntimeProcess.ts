import type { FinishedTurnStatus, RuntimeSkill } from './runtimeMessages.ts'
import type { CompactionOutcome, ThreadContext, ThreadContextRequest } from './threadContext.ts'

export type RuntimeMessageListener = (message: unknown) => boolean | void

export type RuntimeSandbox = 'read-only' | 'workspace-write'
export type RuntimeApprovalPolicy = 'never' | 'on-request' | 'untrusted'

export type RuntimeInput =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string }
  | { type: 'skill'; name: string; path?: string }

export interface OpenThreadRequest {
  /** The Thread to continue. A new one starts without it. */
  threadId?: string
  cwd: string
  sandbox: RuntimeSandbox
  approvalPolicy: RuntimeApprovalPolicy
  developerInstructions?: string
  model?: string
  modelProvider?: string
  /** Makes a Thread that Codex does not keep, for work that is not part of a Conversation. */
  temporary?: { source: string; config: object }
  /** Keeps a new Thread that holds one Turn out of the provider's own session history. */
  singleTurn?: boolean
}

/** The Thread as the runtime reports it; adapters leave out what they do not know. */
export interface OpenedThread {
  id: string
  cwd?: string | null
  model?: string | null
  modelProvider?: string | null
}

export interface StartTurnRequest {
  threadId: string
  /** The workspace that a writing Turn may change. */
  cwd: string
  input: RuntimeInput[]
  /** Files outside the workspace that the agent may read, but not change, without asking. */
  readableFiles?: readonly string[]
  /** Replaces the sandbox with which the Thread was opened. */
  sandbox?: RuntimeSandbox
  approvalPolicy?: RuntimeApprovalPolicy
  model?: string
  effort?: string
  outputSchema?: object
  metadata?: Record<string, string>
}

export interface StartedTurn {
  id: string
  status: FinishedTurnStatus | 'inProgress'
  error?: { message: string } | null
}

export interface SteerTurnRequest {
  threadId: string
  /** The Turn that must still be running. */
  turnId: string
  input: RuntimeInput[]
}

/** What a runtime did with input for a running Turn. Only accepted input reaches the agent. */
export type SteerOutcome = 'accepted' | 'unsupported' | 'turnEnded'

export interface RewindThreadRequest {
  threadId: string
  /** Number of active Turns to keep in the provider Thread. */
  keepTurnCount: number
}

/** A process that belongs to a provider. */
export interface ProviderProcess {
  readonly running: boolean
  /** Whether a Turn is running, where the runtime can tell. */
  readonly busy?: boolean
  onBusyChanged?: () => void
  stop: () => Promise<void>
}

/**
 * What Conversations and Agent Runs need from an Agent Runtime. Its messages have the form of the
 * Codex app-server protocol; other runtimes translate their own events into it.
 */
export interface AgentRuntimeProcess extends ProviderProcess {
  onMessage: (listener: RuntimeMessageListener) => () => void
  openThread: (request: OpenThreadRequest, signal?: AbortSignal) => Promise<OpenedThread>
  startTurn: (request: StartTurnRequest, signal?: AbortSignal) => Promise<StartedTurn>
  /** Adds input to a running Turn without stopping it. */
  steerTurn: (request: SteerTurnRequest) => Promise<SteerOutcome>
  interruptTurn: (threadId: string, turnId: string) => Promise<void>
  closeThread: (threadId: string) => Promise<void>
  /** Reads how full the context of an open Thread is, without a model request. */
  readContext: (request: ThreadContextRequest, signal?: AbortSignal) => Promise<ThreadContext>
  /**
   * Has the runtime compact an open Thread between Turns, which costs a model request. Aborting
   * cancels it. The outcome is `unsupported` unless the runtime is known to be able to.
   */
  compactThread: (request: ThreadContextRequest, signal?: AbortSignal) => Promise<CompactionOutcome>
  listSkills: (cwd: string, reload: boolean) => Promise<RuntimeSkill[]>
  /** Whether agents can start other agents, which some skills depend on. */
  supportsDelegation: () => Promise<boolean>
  /** The items of every Turn of a Thread, where the runtime can read them back. */
  readThreadItems?: (threadId: string) => Promise<unknown[][]>
  /**
   * Moves an open Thread back to an earlier Turn inside the runtime itself, where the runtime has
   * a verified operation for it.
   */
  rewindThread?: (request: RewindThreadRequest) => Promise<void>
  /** Answers to a request. They do nothing once the process has stopped. */
  approve: (id: number | string) => void
  decline: (id: number | string) => void
  declineElicitation: (id: number | string) => void
}
