import { UserFacingError } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  diagnosticReportSchema,
  type DiagnosticReply,
  type DiagnosticReport,
  type DiagnosticTrigger
} from '../../shared/diagnostics.ts'
import { AtomicJsonFile } from '../persistence/AtomicJsonFile.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import { collectEvidence, type DiagnosticDirectory } from './collectEvidence.ts'
import { redactDiagnostic } from './redact.ts'

const version = { major: 1, minor: 0 }
const storeSchema = z.object({
  schemaVersion: z.object({ major: z.number(), minor: z.number() }),
  reports: z.array(diagnosticReportSchema).max(10)
})
const markerSchema = z.object({
  sessionId: z.uuid(),
  lastWorkItemId: z.uuid().nullable(),
  crashCaptured: z.boolean()
})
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
  private readonly file: AtomicJsonFile<z.infer<typeof storeSchema>>
  private readonly sessionId = randomUUID()
  private reports: DiagnosticReport[] = []
  private state: PersistedAppState = emptyState
  private lastWorkItemId: string | null = null
  private crashCaptured = false
  private queue: Promise<void> = Promise.resolve()
  private unsubscribe?: () => void
  private failedRuns = new Set<string>()
  private noticeIds = new Set<string>()
  private writable = true
  private failure?: string
  private closing = false
  private pending = 0
  private rendererGeneration = 0
  private evidenceUnavailable = false

  constructor(
    userData: string,
    persistence: PersistenceService,
    directory: DiagnosticDirectory,
    app: DiagnosticReport['app']
  ) {
    this.path = join(userData, 'diagnostics')
    this.persistence = persistence
    this.directory = directory
    this.app = app
    this.file = new AtomicJsonFile(this.path, 'reports.json', storeSchema, version)
  }

  async initialize(): Promise<void> {
    const stored = await this.file.read({ schemaVersion: version, reports: [] })
    if (stored.ok) this.reports = stored.value.reports
    else {
      this.writable = false
      this.failure = stored.error.message
    }
    try {
      const fatal = diagnosticReportSchema.parse(
        JSON.parse(readFileSync(join(this.path, 'fatal-report.json'), 'utf8'))
      )
      if (!this.reports.some((report) => report.id === fatal.id))
        this.reports = [fatal, ...this.reports]
          .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
          .slice(0, 10)
      if (await this.save()) rmSync(join(this.path, 'fatal-report.json'), { force: true })
    } catch (error) {
      if (!isMissing(error))
        this.failure = 'The emergency diagnostic report could not be recovered.'
    }
    const state = await this.persistence.load()
    if (state.ok) this.state = state.value
    this.evidenceUnavailable = !state.ok
    let previous: z.infer<typeof markerSchema> | undefined
    try {
      previous = markerSchema.parse(
        JSON.parse(readFileSync(join(this.path, 'session.json'), 'utf8'))
      )
    } catch (error) {
      if (!isMissing(error)) this.failure = 'The previous session marker could not be read.'
    }
    this.lastWorkItemId = previous?.lastWorkItemId ?? null
    if (previous && !previous.crashCaptured)
      await this.capture(
        'unexpected-shutdown',
        'Previous session ended unexpectedly. The cause and stack trace are unavailable.'
      )
    this.noticeIds = new Set(this.reports.filter((report) => !report.seen).map(({ id }) => id))
    this.writeMarker()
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
    if (!id || id === this.lastWorkItemId) return
    this.lastWorkItemId = id
    this.writeMarker()
  }

  rendererResponsive(): void {
    this.rendererGeneration++
    if (!this.crashCaptured) return
    this.crashCaptured = false
    this.writeMarker()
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
        ...(this.lastWorkItemId ? [this.lastWorkItemId] : [])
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
      this.failure = 'Diagnostic capture queue is full; some reports were omitted.'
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
        const evidence = await collectEvidence(snapshot, ids, this.directory)
        const report = this.makeReport(trigger, error, ids, evidence)
        if (evidenceUnavailable)
          report.limitations = [
            ...report.limitations,
            'Persisted state unavailable; Work Item evidence may be incomplete.'
          ]
        this.reports.push(report)
      }
      this.reports.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
      this.reports = this.reports.slice(0, 10)
      const saved = await this.save()
      if (
        saved &&
        trigger === 'renderer-crash' &&
        !this.closing &&
        rendererGeneration === this.rendererGeneration
      ) {
        this.crashCaptured = true
        this.writeMarker()
      }
    })
    this.queue = operation
      .catch(() => {
        this.failure = 'Could not capture a diagnostic report.'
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
      const temp = join(this.path, 'fatal.tmp')
      mkdirSync(this.path, { recursive: true })
      writeFileSync(temp, JSON.stringify(report, null, 2), { mode: 0o600 })
      renameSync(temp, join(this.path, 'fatal-report.json'))
      this.reports = [report, ...this.reports].slice(0, 10)
      this.crashCaptured = true
      this.writeMarker()
    } catch {
      this.failure = 'Could not save the fatal-error report.'
    }
  }

  snapshot(): DiagnosticReply {
    return {
      reports: this.reports.map(
        ({
          evidence: _evidence,
          sessionId: _session,
          app: _app,
          workItemIds: _ids,
          limitations: _limits,
          ...summary
        }) => {
          void _evidence
          void _session
          void _app
          void _ids
          void _limits
          return summary
        }
      ),
      noticeCount: this.reports.filter((report) => this.noticeIds.has(report.id) && !report.seen)
        .length,
      ...(this.failure ? { error: this.failure } : {})
    }
  }

  report(id: string): DiagnosticReport {
    const report = this.reports.find((report) => report.id === id)
    if (!report) throw new UserFacingError('Diagnostic report was not found.')
    return report
  }

  async exportWorkItem(id: string): Promise<DiagnosticReport> {
    const state = await this.persistence.load()
    if (!state.ok) throw new UserFacingError(state.error.message)
    if (!state.value.workItems.some((item) => item.id === id))
      throw new UserFacingError('Work Item was not found.')
    return this.makeReport(
      'manual',
      'Manual Work Item export',
      [id],
      await collectEvidence(state.value, [id], this.directory)
    )
  }

  async acknowledge(): Promise<void> {
    this.queue = this.queue
      .then(async () => {
        for (const report of this.reports) if (this.noticeIds.has(report.id)) report.seen = true
        await this.save()
      })
      .catch(() => {
        this.failure = 'Could not dismiss the diagnostic notice.'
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
        this.failure = 'Could not delete the diagnostic report.'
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
      rmSync(join(this.path, 'session.json'), { force: true })
    } catch {
      this.failure = 'Could not clear the session marker.'
    }
  }

  private async save(): Promise<boolean> {
    if (!this.writable) return false
    const result = await this.file.write({ schemaVersion: version, reports: this.reports })
    if (!result.ok) this.failure = result.error.message
    return result.ok
  }

  private writeMarker(): void {
    try {
      mkdirSync(this.path, { recursive: true })
      const temp = join(this.path, 'session.tmp')
      writeFileSync(
        temp,
        JSON.stringify({
          sessionId: this.sessionId,
          lastWorkItemId: this.lastWorkItemId,
          crashCaptured: this.crashCaptured
        }),
        { mode: 0o600 }
      )
      renameSync(temp, join(this.path, 'session.json'))
    } catch {
      this.failure = 'Could not save the session marker.'
    }
  }
}

function isMissing(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'
}

function diagnosticError(error: string): string {
  const text = String(redactDiagnostic(error))
  return text.length > 20_000 ? `${text.slice(0, 19_950)}[truncated: error limit]` : text
}
