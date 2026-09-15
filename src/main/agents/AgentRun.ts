export type AgentRunSnapshot<Result> =
  | Readonly<{ runId: string; workItemId: string; status: 'running' }>
  | Readonly<{ runId: string; workItemId: string; status: 'completed'; result: Result }>
  | Readonly<{ runId: string; workItemId: string; status: 'failed'; message: string }>
  | Readonly<{ runId: string; workItemId: string; status: 'interrupted' }>

export type AgentRunExecutor<Result> = (signal: AbortSignal) => Promise<Result>
export type AgentRunListener<Result> = (snapshot: AgentRunSnapshot<Result>) => void

export class AgentRun<Result> {
  readonly runId: string
  readonly workItemId: string
  readonly done: Promise<AgentRunSnapshot<Result>>

  private controller = new AbortController()
  private current: AgentRunSnapshot<Result>
  private execute: AgentRunExecutor<Result>
  private listener: AgentRunListener<Result>
  private failureMessage: string
  private resolveDone!: (snapshot: AgentRunSnapshot<Result>) => void
  private started = false

  constructor(
    runId: string,
    workItemId: string,
    execute: AgentRunExecutor<Result>,
    listener: AgentRunListener<Result>,
    failureMessage = 'Agent Run failed.'
  ) {
    this.runId = runId
    this.workItemId = workItemId
    this.execute = execute
    this.listener = listener
    this.failureMessage = failureMessage
    this.current = { runId, workItemId, status: 'running' }
    this.done = new Promise((resolve) => {
      this.resolveDone = resolve
    })
  }

  get snapshot(): AgentRunSnapshot<Result> {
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
    this.finish({ runId: this.runId, workItemId: this.workItemId, status: 'interrupted' })
  }

  private async run(): Promise<void> {
    try {
      const result = await this.execute(this.controller.signal)
      this.finish({ runId: this.runId, workItemId: this.workItemId, status: 'completed', result })
    } catch {
      if (this.controller.signal.aborted) return
      this.finish({
        runId: this.runId,
        workItemId: this.workItemId,
        status: 'failed',
        message: this.failureMessage
      })
    }
  }

  private finish(snapshot: AgentRunSnapshot<Result>): void {
    if (this.current.status !== 'running') return
    this.current = snapshot
    this.listener(snapshot)
    this.resolveDone(snapshot)
  }
}
