import { errorCode } from '../errorCode.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  diagnosticReportSchema,
  diagnosticSummarySchema,
  type DiagnosticReply,
  type DiagnosticReport,
  type DiagnosticTrigger
} from '../../shared/diagnostics.ts'
import { AtomicJsonFile } from '../persistence/AtomicJsonFile.ts'
import { SavedState } from '../persistence/SavedState.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import type { PerformanceSnapshot } from '../../shared/performance.ts'
import { collectEvidence, type DiagnosticDirectory } from './collectEvidence.ts'
import { redactDiagnostic } from './redact.ts'
import { replaceFile } from './replaceFile.ts'
import { SessionMarker } from './SessionMarker.ts'

const version = { major: 1, minor: 0 }
const storeSchema = z.object({
  schemaVersion: z.object({ major: z.number(), minor: z.number() }),
  reports: z.array(diagnosticReportSchema).max(10)
})
const fatalReportName = 'fatal-report.json'
const emptyState: PersistedAppState = { projects: [], ideas: [], workItems: [], conversations: [] }
const limits = [
  'Redaction is best effort. Review before sharing.',
  'Attachment contents and environment variables are excluded.',
  'Oversized content is replaced by explicit truncation markers.'
]

export class DiagnosticService {
  private readonly path: string
  private readonly persistence: PersistenceService
  private readonly directory: DiagnosticDirectory
  private readonly app: DiagnosticReport['app']
  private readonly performanceSnapshot?: () => PerformanceSnapshot
  private readonly file: AtomicJsonFile<z.infer<typeof storeSchema>>
  private readonly sessionId = randomUUID()
  private readonly marker: SessionMarker
  private reports: DiagnosticReport[] = []
  private state: PersistedAppState = emptyState
  private queue: Promise<void> = Promise.resolve()
  private unsubscribe?: () => void
  private failedRuns = new Set<string>()
  private noticeIds = new Set<string>()
  private writable = true
  private failure: string | null = null
  /** Cleared by the next successful save, unlike `failure`. */
  private lastFailure: string | null = null
  private closing = false
  private pending = 0
  private rendererGeneration = 0
  private evidenceUnavailable = false

  constructor(
    userData: string,
    persistence: PersistenceService,
    directory: DiagnosticDirectory,
    app: DiagnosticReport['app'],
    performanceSnapshot?: () => PerformanceSnapshot
  ) {
    this.path = join(userData, 'diagnostics')
    this.marker = new SessionMarker(this.path, this.sessionId)
    this.persistence = persistence
    this.directory = directory
    this.app = app
    this.performanceSnapshot = performanceSnapshot
    this.file = new AtomicJsonFile(this.path, 'reports.json', storeSchema, version)
  }

  async initialize(): Promise<void> {
    const stored = await this.file.read({ schemaVersion: version, reports: [] })
    if (stored.ok) this.reports = stored.value.reports
    else {
      this.writable = false
      this.failure = stored.error.message
    }
    await this.recoverFatalReport()
    const state = await this.persistence.load()
    if (state.ok) this.state = state.value
    this.evidenceUnavailable = !state.ok
    const lastWorkItemId = await this.reportUnexpectedShutdown()
    this.noticeIds = new Set(this.reports.filter((report) => !report.seen).map(({ id }) => id))
    this.updateMarker({ lastWorkItemId })
  }

  /** Moves the report of a fatal error, which was saved in its own file, to the others. */
  private async recoverFatalReport(): Promise<void> {
    const path = join(this.path, fatalReportName)
    try {
      const fatal = diagnosticReportSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
      if (!this.reports.some((report) => report.id === fatal.id)) this.keepLatest(fatal)
      if (await this.save()) rmSync(path, { force: true })
    } catch (error) {
      if (errorCode(error) !== 'ENOENT')
        this.failure = 'The emergency diagnostic report could not be recovered.'
    }
  }

  /** Returns the Work Item that was in use when the previous session ended without closing. */
  private async reportUnexpectedShutdown(): Promise<string | null> {
    let previous: ReturnType<SessionMarker['readPrevious']>
    try {
      previous = this.marker.readPrevious()
    } catch {
      this.failure = 'The previous session marker could not be read.'
      return null
    }
    if (!previous) return null
    const { crashCaptured, lastWorkItemId } = previous
    if (!crashCaptured)
      await this.capture(
        'unexpected-shutdown',
        'Previous session ended unexpectedly. The cause and stack trace are unavailable.',
        lastWorkItemId ? [lastWorkItemId] : []
      )
    return lastWorkItemId
  }

  async watch(): Promise<void> {
    const current = await this.persistence.load()
    if (current.ok) this.state = current.value
    this.evidenceUnavailable = !current.ok
    this.failedRuns = new Set(
      this.state.workItems.flatMap((item) =>
        [...item.implementationRuns, ...item.reviewRuns]
          .filter((run) => run.status === 'failed')
          .map((run) => run.id)
      )
    )
    this.unsubscribe = this.persistence.onSaved((state) => {
      this.state = state
      this.evidenceUnavailable = false
      for (const item of state.workItems)
        for (const run of [...item.implementationRuns, ...item.reviewRuns]) {
          if (run.status !== 'failed' || this.failedRuns.has(run.id)) continue
          this.failedRuns.add(run.id)
          const conversation = state.conversations.find(
            (record) =>
              record.workItemId === item.id && record.turns.some((turn) => turn.runId === run.id)
          )
          const error =
            conversation?.turns.findLast((turn) => turn.runId === run.id)?.error ??
            'Agent Runtime failed.'
          void this.capture('failed-run', error, [item.id], state)
        }
    })
  }

  setContext(id: string | null): void {
    if (id && id !== this.marker.lastWorkItemId) this.updateMarker({ lastWorkItemId: id })
  }

  rendererResponsive(): void {
    this.rendererGeneration++
    if (this.marker.crashCaptured) this.updateMarker({ crashCaptured: false })
  }

  private ids(state: PersistedAppState, extra: string[] = []): string[] {
    return [
      ...new Set([
        ...extra,
        ...state.workItems
          .filter((item) =>
            [...item.implementationRuns, ...item.reviewRuns].some((run) =>
              ['starting', 'active', 'paused'].includes(run.status)
            )
          )
          .map((item) => item.id),
        ...(this.marker.lastWorkItemId ? [this.marker.lastWorkItemId] : [])
      ])
    ].sort()
  }

  private makeReport(
    trigger: DiagnosticTrigger,
    error: string,
    ids: string[],
    evidence: unknown
  ): DiagnosticReport {
    const now = new Date().toISOString()
    return {
      id: randomUUID(),
      formatVersion: 1,
      sessionId: this.sessionId,
      trigger,
      capturedAt: now,
      lastSeenAt: now,
      occurrences: 1,
      seen: false,
      app: this.app,
      error: diagnosticError(error),
      workItemIds: ids,
      evidence: redactDiagnostic(evidence),
      limitations: limits
    }
  }

  capture(
    trigger: DiagnosticTrigger,
    error: string,
    extra: string[] = [],
    state?: PersistedAppState
  ): Promise<void> {
    if (this.closing) return Promise.resolve()
    if (this.pending >= 20) {
      this.lastFailure = 'Diagnostic capture queue is full; some reports were omitted.'
      return Promise.resolve()
    }
    this.pending++
    const rendererGeneration = this.rendererGeneration
    const snapshot = state ?? this.state
    const ids = this.ids(snapshot, extra)
    const evidenceUnavailable = !state && this.evidenceUnavailable
    const operation = this.queue.then(async () => {
      if (this.closing) return
      const sanitized = diagnosticError(error)
      const previous = this.reports.find(
        (report) =>
          report.sessionId === this.sessionId &&
          report.trigger === trigger &&
          report.error === sanitized &&
          report.workItemIds.join() === ids.join()
      )
      if (previous) {
        previous.occurrences++
        previous.lastSeenAt = new Date().toISOString()
        previous.seen = false
      } else {
        const evidence = await collectEvidence(
          snapshot,
          ids,
          this.directory,
          this.performanceSnapshot
        )
        const report = this.makeReport(trigger, error, ids, evidence)
        if (evidenceUnavailable)
          report.limitations = [
            ...report.limitations,
            'Persisted state unavailable; Work Item evidence may be incomplete.'
          ]
        this.reports.push(report)
      }
      this.keepLatest()
      const saved = await this.save()
      if (
        saved &&
        trigger === 'renderer-crash' &&
        !this.closing &&
        rendererGeneration === this.rendererGeneration
      )
        this.updateMarker({ crashCaptured: true })
    })
    this.queue = operation
      .catch(() => {
        this.lastFailure = 'Could not capture a diagnostic report.'
      })
      .finally(() => {
        this.pending--
      })
    return this.queue
  }

  /** An exception observer must not suppress the exception or depend on async I/O. */
  captureFatal(error: unknown): void {
    try {
      const ids = this.ids(this.state)
      const report = this.makeReport(
        'app-error',
        error instanceof Error ? (error.stack ?? error.message) : String(error),
        ids,
        {
          workItems: this.state.workItems.filter((item) => ids.includes(item.id)),
          conversations: this.state.conversations.filter(
            (record) => record.workItemId && ids.includes(record.workItemId)
          ),
          currentGit: { unavailable: 'Fatal error: live Git collection skipped.' }
        }
      )
      // A separate emergency file cannot be overwritten by an in-flight regular save.
      replaceFile(this.path, fatalReportName, JSON.stringify(report, null, 2))
      this.keepLatest(report)
      this.updateMarker({ crashCaptured: true })
    } catch {
      this.failure = 'Could not save the fatal-error report.'
    }
  }

  snapshot(): DiagnosticReply {
    const state = {
      reports: this.reports.map((report) => diagnosticSummarySchema.parse(report)),
      noticeCount: this.reports.filter((report) => this.noticeIds.has(report.id) && !report.seen)
        .length
    }
    const error = this.failure ?? this.lastFailure
    return error ? { ok: false, error, ...state } : { ok: true, ...state }
  }

  report(id: string): DiagnosticReport {
    const report = this.reports.find((report) => report.id === id)
    if (!report) throw new UserFacingError('Diagnostic report was not found.')
    return report
  }

  async exportWorkItem(id: string): Promise<DiagnosticReport> {
    const state = await new SavedState(this.persistence).state()
    if (!state.workItems.some((item) => item.id === id))
      throw new UserFacingError('Work Item was not found.')
    return this.makeReport(
      'manual',
      'Manual Work Item export',
      [id],
      await collectEvidence(state, [id], this.directory, this.performanceSnapshot)
    )
  }

  async acknowledge(): Promise<void> {
    this.queue = this.queue
      .then(async () => {
        for (const report of this.reports) if (this.noticeIds.has(report.id)) report.seen = true
        await this.save()
      })
      .catch(() => {
        this.lastFailure = 'Could not dismiss the diagnostic notice.'
      })
    await this.queue
  }

  async remove(id: string): Promise<void> {
    this.queue = this.queue
      .then(async () => {
        this.reports = this.reports.filter((report) => report.id !== id)
        await this.save()
      })
      .catch(() => {
        this.lastFailure = 'Could not delete the diagnostic report.'
      })
    await this.queue
  }

  async settle(): Promise<void> {
    await this.queue
  }

  async closeClean(): Promise<void> {
    this.closing = true
    this.unsubscribe?.()
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      this.settle(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 4000)
      })
    ])
    clearTimeout(timer)
    try {
      this.marker.clear()
    } catch {
      this.failure = 'Could not clear the session marker.'
    }
  }

  private async save(): Promise<boolean> {
    if (!this.writable) return false
    const result = await this.file.write({ schemaVersion: version, reports: this.reports })
    this.lastFailure = result.ok ? null : result.error.message
    return result.ok
  }

  private updateMarker(change: Parameters<SessionMarker['update']>[0]): void {
    try {
      this.marker.update(change)
    } catch {
      this.lastFailure = 'Could not save the session marker.'
    }
  }

  private keepLatest(...added: DiagnosticReport[]): void {
    this.reports = [...added, ...this.reports]
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
      .slice(0, 10)
  }
}

function diagnosticError(error: string): string {
  const text = String(redactDiagnostic(error))
  return text.length > 20_000 ? `${text.slice(0, 19_950)}[truncated: error limit]` : text
}
