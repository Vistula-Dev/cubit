const settleMs = 150
const maxWaitMs = 1000

/** Runs once changes settle, or after a maximum wait when they never do. */
export class SettleTimer {
  private settle: ReturnType<typeof setTimeout> | undefined
  private limit: ReturnType<typeof setTimeout> | undefined
  private readonly run: () => void

  constructor(run: () => void) {
    this.run = run
  }

  get pending(): boolean {
    return this.limit !== undefined
  }

  schedule(): void {
    clearTimeout(this.settle)
    this.settle = setTimeout(this.fire, settleMs)
    this.limit ??= setTimeout(this.fire, maxWaitMs)
  }

  cancel(): void {
    clearTimeout(this.settle)
    clearTimeout(this.limit)
    this.settle = this.limit = undefined
  }

  private fire = (): void => {
    this.cancel()
    this.run()
  }
}
