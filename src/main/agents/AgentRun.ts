export type AgentRunSnapshot<Result, Kind extends string = string> =
  | Readonly<{ kind: Kind; runId: string; workItemId: string; status: 'running' }>
  | Readonly<{
      kind: Kind
      runId: string
      workItemId: string
      status: 'completed'
      result: Result
    }>
  | Readonly<{
      kind: Kind
      runId: string
      workItemId: string
      status: 'failed'
      message: string
    }>
  | Readonly<{ kind: Kind; runId: string; workItemId: string; status: 'interrupted' }>

export type AgentRunExecutor<Result> = (signal: AbortSignal) => Promise<Result>
export type AgentRunListener<Result, Kind extends string = string> = (
  snapshot: AgentRunSnapshot<Result, Kind>
) => void

export class AgentRun<Result, Kind extends string = string> {
  readonly kind: Kind
  readonly runId: string
  readonly workItemId: string
  readonly done: Promise<AgentRunSnapshot<Result, Kind>>

  private controller = new AbortController()
  private current: AgentRunSnapshot<Result, Kind>
  private execute: AgentRunExecutor<Result>
  private listener: AgentRunListener<Result, Kind>
  private failureMessage: string
  private resolveDone!: (snapshot: AgentRunSnapshot<Result, Kind>) => void
  private started = false

  constructor(
    kind: Kind,
    runId: string,
    workItemId: string,
    execute: AgentRunExecutor<Result>,
    listener: AgentRunListener<Result, Kind>,
    failureMessage = 'Agent Run failed.'
  ) {
    this.kind = kind
    this.runId = runId
    this.workItemId = workItemId
    this.execute = execute
    this.listener = listener
    this.failureMessage = failureMessage
    this.current = { kind, runId, workItemId, status: 'running' }
    this.done = new Promise((resolve) => {
      this.resolveDone = resolve
    })
  }

  get snapshot(): AgentRunSnapshot<Result, Kind> {
    return this.current
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.listener(this.current)
    void this.run()
  }

  cancel(): void {
    if (this.current.status !== 'running') return
    this.controller.abort()
    this.finish({
      kind: this.kind,
      runId: this.runId,
      workItemId: this.workItemId,
      status: 'interrupted'
    })
  }

  discard(): void {
    if (this.current.status !== 'running') return
    this.controller.abort()
    this.finish(
      {
        kind: this.kind,
        runId: this.runId,
        workItemId: this.workItemId,
        status: 'interrupted'
      },
      false
    )
  }

  private async run(): Promise<void> {
    try {
      const result = await this.execute(this.controller.signal)
      this.finish({
        kind: this.kind,
        runId: this.runId,
        workItemId: this.workItemId,
        status: 'completed',
        result
      })
    } catch (error) {
      if (this.controller.signal.aborted) return
      this.finish({
        kind: this.kind,
        runId: this.runId,
        workItemId: this.workItemId,
        status: 'failed',
        message: safeFailureMessage(error, this.failureMessage)
      })
    }
  }

  private finish(snapshot: AgentRunSnapshot<Result, Kind>, notify = true): void {
    if (this.current.status !== 'running') return
    this.current = snapshot
    if (notify) this.listener(snapshot)
    this.resolveDone(snapshot)
  }
}

function safeFailureMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback
  return error.message.replace(/\s+/g, ' ').trim().slice(0, 300) || fallback
}
