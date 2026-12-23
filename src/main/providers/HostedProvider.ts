import type { Allowance, ProviderModel } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import type { ProviderRuntime } from './ProviderRuntime.ts'

/** What the provider manager offers to the provider it manages. */
export interface ProviderHost {
  readonly runtime: ProviderRuntime
  /** The configured home of the provider. Without one the provider uses its own default. */
  home: () => string | null
  /** Whether agents leave credits for themselves out of what they write to Git and GitHub. */
  removeAgentCredits: () => boolean
  /** Makes a started process the one that belongs to the provider. */
  adopt: (process: AgentRuntimeProcess) => void
  exited: (process: AgentRuntimeProcess) => void
}

export interface ProviderInspection {
  version: string | null
  authenticated: boolean
  /** The subscription plan, where the CLI reports one. */
  plan?: string | null
  /** Empty until the user is signed in. */
  models: ProviderModel[]
}

/** The steps that differ between the providers with an account of their own. */
export interface HostedProvider {
  /** Tells a user who is not signed in what to do. */
  readonly signInMessage: string
  environment: () => NodeJS.ProcessEnv
  /** Returns the running process of the provider, which it starts if there is none. */
  connect: (signal: AbortSignal) => Promise<AgentRuntimeProcess>
  inspect: (signal: AbortSignal) => Promise<ProviderInspection>
  /** Returns null for an account without subscription limits. */
  readAllowance: (signal: AbortSignal) => Promise<Allowance | null>
}
