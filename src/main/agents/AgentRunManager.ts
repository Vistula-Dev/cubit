import {
  AgentRun,
  type AgentRunExecutor,
  type AgentRunListener,
  type AgentRunSnapshot
} from './AgentRun.ts'

export class AgentRunManager<Result, Kind extends string = string> {
  private active: AgentRun<Result, Kind> | undefined
  private latestByWorkItem = new Map<string, AgentRun<Result, Kind>>()
  private listeners = new Set<AgentRunListener<Result, Kind>>()

  start(
    kind: Kind,
    runId: string,
    workItemId: string,
    execute: AgentRunExecutor<Result>,
    failureMessage?: string
  ): AgentRun<Result, Kind> {
    if (this.active) throw new Error('An Agent Run is already active.')

    const run = new AgentRun(
      kind,
      runId,
      workItemId,
      execute,
      (snapshot) => {
        if (snapshot.status !== 'running' && this.active === run) this.active = undefined
        this.listeners.forEach((listener) => listener(snapshot))
      },
      failureMessage
    )
    this.active = run
    this.latestByWorkItem.set(workItemId, run)
    run.start()
    return run
  }

  latest(workItemId: string): AgentRunSnapshot<Result, Kind> | null {
    return this.latestByWorkItem.get(workItemId)?.snapshot ?? null
  }

  snapshots(): AgentRunSnapshot<Result, Kind>[] {
    return [...this.latestByWorkItem.values()].map(({ snapshot }) => snapshot)
  }

  get hasActiveRun(): boolean {
    return Boolean(this.active)
  }

  cancel(runId: string): void {
    if (this.active?.runId === runId) this.active.cancel()
  }

  cancelActive(): void {
    this.active?.cancel()
  }

  discard(workItemId: string): void {
    if (this.active?.workItemId === workItemId) this.active.discard()
    this.latestByWorkItem.delete(workItemId)
  }

  subscribe(listener: AgentRunListener<Result, Kind>): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
