import { elapsedWork, type TurnTiming } from '../../shared/turnTiming.ts'

export class TurnClock {
  readonly snapshot: TurnTiming = { elapsedMs: 0, runningSince: Date.now() }

  elapsed(): number {
    return elapsedWork(this.snapshot)
  }

  setPending(count: number): void {
    if (count) this.stop()
    else this.snapshot.runningSince ??= Date.now()
  }

  stop(): void {
    this.snapshot.elapsedMs = this.elapsed()
    this.snapshot.runningSince = null
  }
}
