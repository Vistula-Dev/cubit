import { errorCode } from '../errorCode.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { readdir, readFile, rm } from 'node:fs/promises'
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
import { writeFileAtomically } from '../persistence/writeFileAtomically.ts'
import { collectEvidence, type DiagnosticDirectory } from './collectEvidence.ts'
import { redactDiagnostic } from './redact.ts'
import { replaceFile } from './replaceFile.ts'
import { SessionMarker } from './SessionMarker.ts'

const version = { major: 1, minor: 0 }
const diagnosticIndexEntrySchema = diagnosticReportSchema.omit({
  evidence: true,
  app: true,
  limitations: true
})
type DiagnosticIndexEntry = z.infer<typeof diagnosticIndexEntrySchema>

const indexStoreSchema = z.object({
  schemaVersion: z.object({ major: z.number(), minor: z.number() }),
  reports: z.array(diagnosticIndexEntrySchema).max(10)
})
const fatalReportName = 'fatal-report.json'
const indexFileName = 'reports-index.json'
const reportsDirectoryName = 'reports'
const emptyState: PersistedAppState = { projects: [], ideas: [], workItems: [], conversations: [] }
const limits = [
  'Redaction is best effort. Review before sharing.',
  'Attachment contents and environment variables are excluded.',
  'Oversized content is replaced by explicit truncation markers.'
]

export interface DiagnosticInitializeOptions {
  /** Defers unexpected-shutdown Git evidence collection until after the main window is shown. */
  deferUnexpectedShutdown?: boolean
}

interface PendingUnexpectedShutdown {
  snapshot: PersistedAppState
  lastWorkItemId: string | null
  evidenceUnavailable: boolean
}

interface CaptureOptions {
  markNotice?: boolean
  evidenceUnavailable?: boolean
}

export class DiagnosticService {
  private readonly path: string
  private readonly persistence: PersistenceService
  private readonly directory: DiagnosticDirectory
  private readonly app: DiagnosticReport['app']
  private readonly performanceSnapshot?: () => PerformanceSnapshot
  private readonly indexFile: AtomicJsonFile<z.infer<typeof indexStoreSchema>>
  private readonly sessionId = randomUUID()
  private readonly marker: SessionMarker
  private reports: DiagnosticIndexEntry[] = []
  /** Full reports of this session that cannot be saved, because the index is unreadable. */
  private readonly unsaved = new Map<string, DiagnosticReport>()
  private queue: Promise<void> = Promise.resolve()
  private unsubscribe?: () => void
  private failedRuns = new Set<string>()
  private noticeIds = new Set<string>()
  private writable = true
  private failure: string | null = null
  onChanged: () => void = () => {}
  /** Cleared by the next successful save, unlike `failure`. */
  private lastFailure: string | null = null
  private closing = false
  private pending = 0
  private rendererGeneration = 0
  private evidenceUnavailable = false
  private pendingUnexpectedShutdown?: PendingUnexpectedShutdown
  private unexpectedShutdownPromise?: Promise<void>

  constructor(
    userData: string,
    persistence: PersistenceService,
    directory: DiagnosticDirectory,
    app: DiagnosticReport['app'],
    performanceSnapshot?: () => PerformanceSnapshot
  ) {
    this.path = join(userData, 'diagnostics')
    this.marker = new SessionMarker(this.path, this.sessionId, {
      onWriteError: () => {
        this.lastFailure = 'Could not save the session marker.'
        this.onChanged()
      }
    })
    this.persistence = persistence
    this.directory = directory
    this.app = app
    this.performanceSnapshot = performanceSnapshot
    this.indexFile = new AtomicJsonFile(this.path, indexFileName, indexStoreSchema, version)
  }

  async initialize(options?: DiagnosticInitializeOptions): Promise<void> {
    const stored = await this.indexFile.read({ schemaVersion: version, reports: [] })
    if (stored.ok) this.reports = stored.value.reports
    else {
      this.writable = false
      this.failure = stored.error.message
    }
    if (this.writable) await this.deleteReportFiles(await this.unlistedReports())
    await this.recoverFatalReport()
    const state = await this.persistence.load()
    this.evidenceUnavailable = !state.ok

    let previous: Awaited<ReturnType<SessionMarker['readPrevious']>> = null
    try {
      previous = await this.marker.readPrevious()
    } catch {
      this.failure = 'The previous session marker could not be read.'
    }
    const lastWorkItemId = previous?.lastWorkItemId ?? null

    this.noticeIds = new Set(this.reports.filter((report) => !report.seen).map(({ id }) => id))
    await this.updateMarkerImmediate({ lastWorkItemId })

    if (previous && !previous.crashCaptured) {
      this.pendingUnexpectedShutdown = {
        snapshot: state.ok ? state.value : emptyState,
        lastWorkItemId,
        evidenceUnavailable: !state.ok
      }
      if (!options?.deferUnexpectedShutdown) {
        await this.collectUnexpectedShutdown()
      }
    }
  }

  /** Runs deferred unexpected-shutdown evidence collection once after window creation. */
  collectUnexpectedShutdown(): Promise<void> {
    if (this.unexpectedShutdownPromise) return this.unexpectedShutdownPromise
    const pending = this.pendingUnexpectedShutdown
    if (!pending) return Promise.resolve()
    this.pendingUnexpectedShutdown = undefined
    this.unexpectedShutdownPromise = this.capture(
      'unexpected-shutdown',
      'Previous session ended unexpectedly. The cause and stack trace are unavailable.',
      pending.lastWorkItemId ? [pending.lastWorkItemId] : [],
      pending.snapshot,
      { markNotice: true, evidenceUnavailable: pending.evidenceUnavailable }
    ).finally(() => {
      this.unexpectedShutdownPromise = undefined
    })
    return this.unexpectedShutdownPromise
  }

  /** Moves the report of a fatal error, which was saved in its own file, to the others. */
  private async recoverFatalReport(): Promise<void> {
    const path = join(this.path, fatalReportName)
    try {
      const text = await readFile(path, 'utf8')
      const fatal = diagnosticReportSchema.parse(JSON.parse(text))
      if (!this.writable) return
      await this.writeReportFile(fatal)
      let evicted: string[] = []
      if (!this.reports.some((report) => report.id === fatal.id)) {
        evicted = this.keepLatest(toIndexEntry(fatal))
      }
      if (await this.saveIndex()) {
        await rm(path, { force: true })
        await this.deleteReportFiles(evicted)
      }
    } catch (error) {
      if (errorCode(error) !== 'ENOENT')
        this.failure = 'The emergency diagnostic report could not be recovered.'
    }
  }

  async watch(): Promise<void> {
    const current = await this.persistence.load()
    this.evidenceUnavailable = !current.ok
    const workItems = current.ok ? current.value.workItems : []
    this.failedRuns = new Set(
      workItems.flatMap((item) =>
        [...item.implementationRuns, ...item.reviewRuns]
          .filter((run) => run.status === 'failed')
          .map((run) => run.id)
      )
    )
    this.unsubscribe = this.persistence.onSaved((state) => {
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
    state?: PersistedAppState,
    options?: CaptureOptions
  ): Promise<void> {
    if (this.closing) return Promise.resolve()
    if (this.pending >= 20) {
      this.lastFailure = 'Diagnostic capture queue is full; some reports were omitted.'
      this.onChanged()
      return Promise.resolve()
    }
    this.pending++
    const rendererGeneration = this.rendererGeneration
    const snapshot = state ?? this.persistence.cachedState() ?? emptyState
    const ids = this.ids(snapshot, extra)
    const evidenceUnavailable = options?.evidenceUnavailable ?? (!state && this.evidenceUnavailable)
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
      let evicted: string[] = []
      if (previous) {
        previous.occurrences++
        previous.lastSeenAt = new Date().toISOString()
        previous.seen = false
        evicted = this.keepLatest()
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
        if (this.writable) await this.writeReportFile(report)
        else this.unsaved.set(report.id, report)
        evicted = this.keepLatest(toIndexEntry(report))
        if (options?.markNotice) this.noticeIds.add(report.id)
      }
      const saved = await this.saveIndex()
      if (saved) await this.deleteReportFiles(evicted)
      if (
        saved &&
        trigger === 'renderer-crash' &&
        !this.closing &&
        rendererGeneration === this.rendererGeneration
      )
        await this.updateMarkerImmediate({ crashCaptured: true })
    })
    this.queue = operation
      .catch(() => {
        this.lastFailure = 'Could not capture a diagnostic report.'
      })
      .finally(() => {
        this.pending--
        this.onChanged()
      })
    return this.queue
  }

  /** An exception observer must not suppress the exception or depend on async I/O. */
  captureFatal(error: unknown): void {
    try {
      const state = this.persistence.cachedState() ?? emptyState
      const ids = this.ids(state)
      const report = this.makeReport(
        'app-error',
        error instanceof Error ? (error.stack ?? error.message) : String(error),
        ids,
        {
          workItems: state.workItems.filter((item) => ids.includes(item.id)),
          conversations: state.conversations.filter(
            (record) => record.workItemId && ids.includes(record.workItemId)
          ),
          currentGit: { unavailable: 'Fatal error: live Git collection skipped.' }
        }
      )
      // A separate emergency file cannot be overwritten by an in-flight regular save.
      replaceFile(this.path, fatalReportName, JSON.stringify(report, null, 2))
      this.keepLatest(toIndexEntry(report))
      this.marker.updateSync({ crashCaptured: true })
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

  /** Lazily loads the full diagnostic report (including evidence) from its per-report file. */
  async report(id: string): Promise<DiagnosticReport> {
    const entry = this.reports.find((report) => report.id === id)
    if (!entry) throw new UserFacingError('Diagnostic report was not found.')
    try {
      const loaded =
        this.unsaved.get(id) ??
        diagnosticReportSchema.parse(JSON.parse(await readFile(this.reportPath(id), 'utf8')))
      return {
        ...loaded,
        occurrences: entry.occurrences,
        lastSeenAt: entry.lastSeenAt,
        seen: entry.seen
      }
    } catch (error) {
      if (errorCode(error) === 'ENOENT')
        throw new UserFacingError('Diagnostic report was not found.')
      throw new UserFacingError('Diagnostic report could not be read.', { cause: error })
    }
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
        await this.saveIndex()
      })
      .catch(() => {
        this.lastFailure = 'Could not dismiss the diagnostic notice.'
      })
    await this.queue
    this.onChanged()
  }

  async remove(id: string): Promise<void> {
    this.queue = this.queue
      .then(async () => {
        this.reports = this.reports.filter((report) => report.id !== id)
        this.unsaved.delete(id)
        if (await this.saveIndex()) await this.deleteReportFiles([id])
      })
      .catch(() => {
        this.lastFailure = 'Could not delete the diagnostic report.'
      })
    await this.queue
    this.onChanged()
  }

  async settle(): Promise<void> {
    await this.unexpectedShutdownPromise
    await this.queue
    await this.marker.flush()
  }

  async closeClean(): Promise<void> {
    this.closing = true
    this.pendingUnexpectedShutdown = undefined
    this.unsubscribe?.()
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      this.queue,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 4000)
      })
    ])
    clearTimeout(timer)
    try {
      await this.marker.clear()
    } catch {
      this.failure = 'Could not clear the session marker.'
    }
  }

  private reportPath(id: string): string {
    return join(this.path, reportsDirectoryName, `${id}.json`)
  }

  private async writeReportFile(report: DiagnosticReport): Promise<void> {
    await writeFileAtomically(this.reportPath(report.id), JSON.stringify(report))
  }

  /** Reports whose files stayed behind when a fatal error dropped them from the index. */
  private async unlistedReports(): Promise<string[]> {
    const listed = new Set(this.reports.map(({ id }) => id))
    const files = await readdir(join(this.path, reportsDirectoryName)).catch(() => [])
    return files
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .filter((id) => !listed.has(id))
  }

  private async deleteReportFiles(ids: readonly string[]): Promise<void> {
    await Promise.all(
      ids.map((id) => rm(this.reportPath(id), { force: true }).catch(() => undefined))
    )
  }

  private async saveIndex(): Promise<boolean> {
    if (!this.writable) return false
    const result = await this.indexFile.write({ schemaVersion: version, reports: this.reports })
    this.lastFailure = result.ok ? null : result.error.message
    return result.ok
  }

  private updateMarker(change: Parameters<SessionMarker['update']>[0]): void {
    void this.marker.update(change).catch(() => {
      this.lastFailure = 'Could not save the session marker.'
      this.onChanged()
    })
  }

  private async updateMarkerImmediate(
    change: Parameters<SessionMarker['update']>[0]
  ): Promise<void> {
    try {
      await this.marker.update(change, { immediate: true })
    } catch {
      this.lastFailure = 'Could not save the session marker.'
      this.onChanged()
    }
  }

  private keepLatest(...added: DiagnosticIndexEntry[]): string[] {
    const sorted = [...added, ...this.reports].sort((a, b) =>
      b.lastSeenAt.localeCompare(a.lastSeenAt)
    )
    this.reports = sorted.slice(0, 10)
    const evicted = sorted.slice(10).map(({ id }) => id)
    for (const id of evicted) this.unsaved.delete(id)
    return evicted
  }
}

function toIndexEntry(report: DiagnosticReport): DiagnosticIndexEntry {
  return {
    id: report.id,
    formatVersion: report.formatVersion,
    sessionId: report.sessionId,
    trigger: report.trigger,
    capturedAt: report.capturedAt,
    lastSeenAt: report.lastSeenAt,
    occurrences: report.occurrences,
    seen: report.seen,
    error: report.error,
    workItemIds: report.workItemIds
  }
}

function diagnosticError(error: string): string {
  const text = String(redactDiagnostic(error))
  return text.length > 20_000 ? `${text.slice(0, 19_950)}[truncated: error limit]` : text
}
